
export type UpscaleFilter =
  | "mitchell"
  | "catmull-rom"
  | "b-spline";

const FILTERS = {
  "mitchell": { B: 1 / 3, C: 1 / 3 },
  "catmull-rom": { B: 0, C: 0.5 },
  "b-spline": { B: 1, C: 0 },
} as const;

const vertexShader = `#version 300 es
in vec2 position;
in vec2 texCoord;

out vec2 vTexCoord;

void main() {
    vTexCoord = texCoord;
    gl_Position = vec4(position, 0.0, 1.0);
}`;

const fragmentShader = `#version 300 es
precision highp float;

uniform sampler2D uVideo;
uniform vec2 uSourceSize;
uniform vec2 uBCR;
uniform float uBrightness;
uniform float uContrast;
uniform float uInvert;
uniform float uAntiRinging;

in vec2 vTexCoord;
out vec4 fragColor;

float cubicWeight(float x, float B, float C) {
    x = abs(x);

    float x2 = x * x;
    float x3 = x2 * x;

    if (x < 1.0) {
        return (
            (12.0 - 9.0 * B - 6.0 * C) * x3 +
            (-18.0 + 12.0 * B + 6.0 * C) * x2 +
            (6.0 - 2.0 * B)
        ) / 6.0;
    }

    if (x < 2.0) {
        return (
            (-B - 6.0 * C) * x3 +
            (6.0 * B + 30.0 * C) * x2 +
            (-12.0 * B - 48.0 * C) * x +
            (8.0 * B + 24.0 * C)
        ) / 6.0;
    }

    return 0.0;
}

void main() {
    vec2 pos = vTexCoord * uSourceSize - 0.5;
    vec2 base = floor(pos);
    vec2 f = fract(pos);

    float B = uBCR.x;
    float C = uBCR.y;

    vec4 wx = vec4(
        cubicWeight(1.0 + f.x, B, C),
        cubicWeight(f.x, B, C),
        cubicWeight(1.0 - f.x, B, C),
        cubicWeight(2.0 - f.x, B, C)
    );

    vec4 wy = vec4(
        cubicWeight(1.0 + f.y, B, C),
        cubicWeight(f.y, B, C),
        cubicWeight(1.0 - f.y, B, C),
        cubicWeight(2.0 - f.y, B, C)
    );

    vec4 result = vec4(0.0);
    float totalWeight = 0.0;

    for (int y = 0; y < 4; y++) {
        for (int x = 0; x < 4; x++) {
            float weight = wx[x] * wy[y];

            vec2 samplePos = (
                base + vec2(float(x - 1), float(y - 1)) + 0.5
            ) / uSourceSize;

            vec4 sampleColor = texture(
                uVideo,
                clamp(samplePos, vec2(0.0), vec2(1.0))
            );

            result += sampleColor * weight;
            totalWeight += weight;
        }
    }

    result /= max(totalWeight, 0.00001);

    vec4 minColor = vec4(1.0);
    vec4 maxColor = vec4(0.0);

    for (int y = 1; y <= 2; y++) {
        for (int x = 1; x <= 2; x++) {
            vec2 samplePos = (
                base + vec2(float(x - 1), float(y - 1)) + 0.5
            ) / uSourceSize;

            vec4 c = texture(
                uVideo,
                clamp(samplePos, vec2(0.0), vec2(1.0))
            );

            minColor = min(minColor, c);
            maxColor = max(maxColor, c);
        }
    }

    vec4 clampedResult = clamp(result, minColor, maxColor);

    result = mix(
        result,
        clampedResult,
        clamp(uAntiRinging, 0.0, 1.0)
    );

    vec3 color = result.rgb;

    color = (color - 0.5) * uContrast + 0.5;
    color *= uBrightness;

    if (uInvert > 0.5) {
        color = 1.0 - color;
    }

    fragColor = vec4(clamp(color, 0.0, 1.0), result.a);
}`;

export class VideoUpscaler {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private texture: WebGLTexture;
  private buffer: WebGLBuffer;

  private uniforms: Record<
    string,
    WebGLUniformLocation | null
  >;

  constructor(canvas: HTMLCanvasElement) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });

    if (!gl) {
      throw new Error("WebGL2 is unavailable");
    }

    this.gl = gl;

    this.program = this.createProgram(
      vertexShader,
      fragmentShader
    );

    const texture = gl.createTexture();

    if (!texture) {
      throw new Error("Unable to create video texture");
    }

    this.texture = texture;

    const buffer = gl.createBuffer();

    if (!buffer) {
      throw new Error("Unable to create vertex buffer");
    }

    this.buffer = buffer;

    gl.useProgram(this.program);

    gl.bindTexture(gl.TEXTURE_2D, texture);

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.NEAREST
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MAG_FILTER,
      gl.NEAREST
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_WRAP_S,
      gl.CLAMP_TO_EDGE
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_WRAP_T,
      gl.CLAMP_TO_EDGE
    );

    const vertices = new Float32Array([
      -1, -1, 0, 0,
       1, -1, 1, 0,
      -1,  1, 0, 1,
       1,  1, 1, 1,
    ]);

    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

    gl.bufferData(
      gl.ARRAY_BUFFER,
      vertices,
      gl.STATIC_DRAW
    );

    const position = gl.getAttribLocation(
      this.program,
      "position"
    );

    const texCoord = gl.getAttribLocation(
      this.program,
      "texCoord"
    );

    gl.enableVertexAttribArray(position);

    gl.vertexAttribPointer(
      position, 2, gl.FLOAT, false, 16, 0
    );

    gl.enableVertexAttribArray(texCoord);

    gl.vertexAttribPointer(
      texCoord, 2, gl.FLOAT, false, 16, 8
    );

    const names = [
      "uVideo",
      "uSourceSize",
      "uBCR",
      "uBrightness",
      "uContrast",
      "uInvert",
      "uAntiRinging",
    ];

    this.uniforms = Object.fromEntries(
      names.map(name => [
        name,
        gl.getUniformLocation(this.program, name),
      ])
    );
  }

  private createProgram(
    vertex: string,
    fragment: string
  ): WebGLProgram {
    const gl = this.gl;

    const compile = (
      type: number,
      source: string
    ): WebGLShader => {
      const shader = gl.createShader(type);

      if (!shader) {
        throw new Error("Unable to create shader");
      }

      gl.shaderSource(shader, source);
      gl.compileShader(shader);

      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
        const error = gl.getShaderInfoLog(shader);

        gl.deleteShader(shader);

        throw new Error(
          error || "Shader compilation failed"
        );
      }

      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, vertex);
    const fs = compile(gl.FRAGMENT_SHADER, fragment);

    const program = gl.createProgram();

    if (!program) {
      throw new Error("Unable to create shader program");
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);

    gl.bindAttribLocation(program, 0, "position");
    gl.bindAttribLocation(program, 1, "texCoord");

    gl.linkProgram(program);

    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const error = gl.getProgramInfoLog(program);

      gl.deleteProgram(program);

      throw new Error(error || "Shader linking failed");
    }

    return program;
  }

  render(
    video: HTMLVideoElement,
    filter: UpscaleFilter,
    brightness = 1,
    contrast = 1,
    invert = false,
    antiRinging = 0.5,
  ) {
    const gl = this.gl;

    if (!video.videoWidth || !video.videoHeight) return;

    const { B, C } = FILTERS[filter];

    gl.useProgram(this.program);

    gl.viewport(
      0, 0,
      gl.canvas.width,
      gl.canvas.height
    );

    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.texture);

    gl.pixelStorei(
      gl.UNPACK_FLIP_Y_WEBGL,
      true
    );

    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      video
    );

    gl.uniform1i(this.uniforms.uVideo, 0);

    gl.uniform2f(
      this.uniforms.uSourceSize,
      video.videoWidth,
      video.videoHeight
    );

    gl.uniform2f(this.uniforms.uBCR, B, C);
    gl.uniform1f(this.uniforms.uBrightness, brightness);
    gl.uniform1f(this.uniforms.uContrast, contrast);
    gl.uniform1f(this.uniforms.uInvert, invert ? 1 : 0);
    gl.uniform1f(this.uniforms.uAntiRinging, antiRinging);

    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  dispose() {
    this.gl.deleteTexture(this.texture);
    this.gl.deleteBuffer(this.buffer);
    this.gl.deleteProgram(this.program);
  }
}
