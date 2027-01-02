import {
  MPVShader,
  MPVShaderPass,
  parseMPVShader,
} from "./MPVShaderParser";

function float32ToFloat16(value: number): number {
  const f32 = new Float32Array(1);
  const u32 = new Uint32Array(f32.buffer);

  f32[0] = value;

  const bits = u32[0];

  const sign = (bits >>> 16) & 0x8000;
  let exponent = ((bits >>> 23) & 0xff) - 127 + 15;
  let mantissa = bits & 0x7fffff;

  if (exponent <= 0) {
    if (exponent < -10) return sign;

    mantissa = (mantissa | 0x800000) >> (1 - exponent);

    return sign | ((mantissa + 0x1000) >> 13);
  }

  if (exponent >= 31) {
    return sign | 0x7c00;
  }

  mantissa += 0x1000;

  if (mantissa & 0x800000) {
    mantissa = 0;
    exponent++;

    if (exponent >= 31) {
      return sign | 0x7c00;
    }
  }

  return sign | (exponent << 10) | (mantissa >> 13);
}

function decodeLUT(hex: string): Uint16Array {
  const clean = hex.replace(/\s+/g, "");

  if (!/^[0-9a-f]*$/i.test(clean)) {
    throw new Error("Invalid LUT hexadecimal data.");
  }

  if (clean.length % 8 !== 0) {
    throw new Error(
      "LUT data must contain complete 32-bit float values."
    );
  }

  const components = new Uint16Array(clean.length / 8);

  const buffer = new ArrayBuffer(4);
  const view = new DataView(buffer);

  for (let i = 0; i < components.length; i++) {
    const raw = Number.parseInt(
      clean.substring(i * 8, i * 8 + 8),
      16
    );

    // Source hexadecimal represents little-endian bytes.
    view.setUint32(0, raw, false);

    const float32 = view.getFloat32(0, true);

    components[i] = float32ToFloat16(float32);
  }
  return components;
}

interface EmbeddedLUT {
  name: string;
  width: number;
  height: number;
  format: string;
  hex: string;
}

function extractEmbeddedLUTs(source: string): EmbeddedLUT[] {
  const lines = source.split(/\r?\n/);
  const textures: EmbeddedLUT[] = [];

  let current: EmbeddedLUT | null = null;
  let readingData = false;

  for (const line of lines) {
    const textureMatch = line.match(
      /^\s*\/\/!TEXTURE\s+(\S+)/
    );

    if (textureMatch) {
      if (current) textures.push(current);

      current = {
        name: textureMatch[1],
        width: 0,
        height: 0,
        format: "",
        hex: "",
      };

      readingData = false;
      continue;
    }

    if (!current) continue;

    const sizeMatch = line.match(
      /^\s*\/\/!SIZE\s+(\d+)\s+(\d+)/
    );

    if (sizeMatch) {
      current.width = Number(sizeMatch[1]);
      current.height = Number(sizeMatch[2]);
      continue;
    }

    const formatMatch = line.match(
      /^\s*\/\/!FORMAT\s+(\S+)/
    );

    if (formatMatch) {
      current.format = formatMatch[1];
      continue;
    }

    if (/^\s*\/\/!FILTER/.test(line)) {
      readingData = true;
      continue;
    }

    if (readingData && line.trim()) {
      if (/^[0-9a-fA-F]+$/.test(line.trim())) {
        current.hex += line.trim();
      }
    }
  }

  if (current) textures.push(current);

  return textures;
}

export class VideoUpscaler {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private videoTexture: WebGLTexture;
  private vao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;
  private lut3Texture: WebGLTexture;
  private lut3ArTexture: WebGLTexture;

  private uniforms: Map<string, WebGLUniformLocation> =
    new Map();

  private disposed = false;

  private constructor(
    private canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    program: WebGLProgram,
    videoTexture: WebGLTexture,
    vao: WebGLVertexArrayObject,
    buffer: WebGLBuffer,
    lut3Texture: WebGLTexture,
    lut3ArTexture: WebGLTexture,
  ) {
    this.gl = gl;
    this.program = program;
    this.videoTexture = videoTexture;
    this.vao = vao;
    this.buffer = buffer;
    this.lut3Texture = lut3Texture;
    this.lut3ArTexture = lut3ArTexture;
  }

  private static createLUTTexture(
    gl: WebGL2RenderingContext,
    lut: EmbeddedLUT,
  ): WebGLTexture {
    if (lut.format !== "rgba16f") {
      throw new Error(
        `Unsupported LUT format: ${lut.format}`
      );
    }

    const data = decodeLUT(lut.hex);

    const expectedComponents =
      lut.width * lut.height * 4;

    const expectedBytes =
      expectedComponents * 2;

    console.log("RAVU LUT validation:", {
      name: lut.name,
      width: lut.width,
      height: lut.height,
      expectedComponents,
      actualComponents: data.length,
      expectedBytes,
      actualBytes: data.byteLength,
    });

    if (data.length !== expectedComponents) {
      throw new Error(
        `Invalid LUT ${lut.name}: expected ${expectedComponents} 16-bit components, received ${data.length}.`
      );
    }

    if (data.byteLength !== expectedBytes) {
      throw new Error(
        `Invalid LUT byte length: ${data.byteLength}. Expected ${expectedBytes}.`
      );
    }

    const texture = gl.createTexture();

    if (!texture) {
      throw new Error(
        `Failed to allocate ${lut.name}`
      );
    }

    gl.bindTexture(gl.TEXTURE_2D, texture);

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MAG_FILTER,
      gl.LINEAR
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

    gl.pixelStorei(
      gl.UNPACK_ALIGNMENT,
      1
    );

    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA16F,
      lut.width,
      lut.height,
      0,
      gl.RGBA,
      gl.HALF_FLOAT,
      data
    );

    const error = gl.getError();

    if (error !== gl.NO_ERROR) {
      gl.deleteTexture(texture);

      throw new Error(
        `Failed uploading ${lut.name}: WebGL error ${error}`
      );
    }

    console.log("RAVU LUT successfully uploaded:", {
      name: lut.name,
      dimensions: `${lut.width}x${lut.height}`,
      components: data.length,
      bytes: data.byteLength,
    });

    return texture;
  }

  static async create(
    canvas: HTMLCanvasElement,
    shaderFiles: string[],
  ): Promise<VideoUpscaler> {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });

    if (!gl) {
      throw new Error("WebGL2 unavailable.");
    }

    const sources = await Promise.all(
      shaderFiles.map(async (file) => {
        const response = await fetch(file);

        if (!response.ok) {
          throw new Error(
            `Unable to load shader ${file}: ${response.status}`
          );
        }

        const source = await response.text();

        if (!source.includes("//!HOOK")) {
          throw new Error(
            `Invalid MPV shader: ${file}`
          );
        }

        return source;
      })
    );

    const parsed: MPVShader[] =
      sources.map(parseMPVShader);

    const luts = sources.flatMap(extractEmbeddedLUTs);

    for (const lut of luts) {
      console.log("RAW LUT:", {
        name: lut.name,
        width: lut.width,
        height: lut.height,
        format: lut.format,
        hexCharacters: lut.hex.length,
        expectedHexCharacters:
          lut.width * lut.height * 4 * 4,
      });
    }

    for (const lut of luts) {
      console.log("LUT DATA SAMPLE:", {
        name: lut.name,
        first64: lut.hex.substring(0, 64),
        first128: lut.hex.substring(0, 128),
      });
    }

    const lut3 = luts.find(
      lut => lut.name === "ravu_zoom_lut3"
    );

    const lut3Ar = luts.find(
      lut => lut.name === "ravu_zoom_lut3_ar"
    );

    if (!lut3 || !lut3Ar) {
      throw new Error("Required RAVU LUTs were not found.");
    }

    const lut3Texture = VideoUpscaler.createLUTTexture(
      gl,
      lut3
    );

    const lut3ArTexture = VideoUpscaler.createLUTTexture(
      gl,
      lut3Ar
    );

    console.log("Embedded RAVU LUTs:", luts.map(lut => ({
      name: lut.name,
      width: lut.width,
      height: lut.height,
      format: lut.format,
      hexCharacters: lut.hex.length,
      decodedBytes: lut.hex.length / 2,
    })));

    const passes = parsed.flatMap(
      shader => shader.passes
    );

    if (!passes.length) {
      throw new Error("No executable shader passes.");
    }

    const pass = passes[0];

    // RAVU LUT textures are required.
    const lutNames = [
      "ravu_zoom_lut3",
      "ravu_zoom_lut3_ar",
    ];

    for (const name of lutNames) {
      if (
        !sources.some(source =>
          source.includes(`//!TEXTURE ${name}`)
        )
      ) {
        throw new Error(
          `Missing embedded LUT declaration: ${name}`
        );
      }
    }

    const vertexSource = `#version 300 es
      precision highp float;

      in vec2 position;
      in vec2 texCoord;

      out vec2 vTexCoord;

      void main() {
        vTexCoord = texCoord;
        gl_Position = vec4(position, 0.0, 1.0);
      }
    `;

    const fragmentSource =
      VideoUpscaler.translateMPVShader(pass);

    const compile = (
      type: number,
      source: string
    ): WebGLShader => {
      const shader = gl.createShader(type);

      if (!shader) {
        throw new Error("Shader allocation failed.");
      }

      gl.shaderSource(shader, source);
      gl.compileShader(shader);

      if (
        !gl.getShaderParameter(
          shader,
          gl.COMPILE_STATUS
        )
      ) {
        const error = gl.getShaderInfoLog(shader);
        gl.deleteShader(shader);

        throw new Error(
          `GLSL compilation failed:\n${error}`
        );
      }

      return shader;
    };

    const vs = compile(gl.VERTEX_SHADER, vertexSource);
    const fs = compile(gl.FRAGMENT_SHADER, fragmentSource);

    const program = gl.createProgram();

    if (!program) {
      throw new Error("Program allocation failed.");
    }

    gl.attachShader(program, vs);
    gl.attachShader(program, fs);

    gl.bindAttribLocation(program, 0, "position");
    gl.bindAttribLocation(program, 1, "texCoord");

    gl.linkProgram(program);

    gl.deleteShader(vs);
    gl.deleteShader(fs);

    if (
      !gl.getProgramParameter(
        program,
        gl.LINK_STATUS
      )
    ) {
      throw new Error(
        gl.getProgramInfoLog(program) ??
        "Program linking failed."
      );
    }

    // Create persistent geometry.
    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();

    if (!vao || !buffer) {
      throw new Error("Geometry allocation failed.");
    }

    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);

    const vertices = new Float32Array([
      -1, -1, 0, 0,
       1, -1, 1, 0,
      -1,  1, 0, 1,
       1,  1, 1, 1,
    ]);

    gl.bufferData(
      gl.ARRAY_BUFFER,
      vertices,
      gl.STATIC_DRAW
    );

    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(
      0, 2, gl.FLOAT, false, 16, 0
    );

    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(
      1, 2, gl.FLOAT, false, 16, 8
    );

    gl.bindVertexArray(null);

    // Video input texture.
    const videoTexture = gl.createTexture();

    if (!videoTexture) {
      throw new Error("Video texture allocation failed.");
    }

    gl.bindTexture(gl.TEXTURE_2D, videoTexture);

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MAG_FILTER,
      gl.LINEAR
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

    const instance = new VideoUpscaler(
      canvas,
      gl,
      program,
      videoTexture,
      vao,
      buffer,
      lut3Texture,
      lut3ArTexture,
    );

    instance.initializeUniforms();

    return instance;
  }

  private static translateMPVShader(
    pass: MPVShaderPass
  ): string {
    let source = pass.source;

    // Replace MPV texture references with WebGL uniforms.
    source = source.replace(
      /\bHOOKED_raw\b/g,
      "uVideo"
    );

    source = source.replace(
      /\bHOOKED_pos\b/g,
      "vTexCoord"
    );

    source = source.replace(
      /\bHOOKED_size\b/g,
      "uVideoSize"
    );

    source = source.replace(
      /\bHOOKED_pt\b/g,
      "uVideoTexel"
    );

    source = source.replace(
      /\bHOOKED_mul\b/g,
      "vec4(1.0)"
    );

    // Build a WebGL2 fragment shader.
    return `#version 300 es

      precision highp float;
      precision highp int;

      uniform sampler2D uVideo;
      uniform sampler2D ravu_zoom_lut3;
      uniform sampler2D ravu_zoom_lut3_ar;

      uniform vec2 uVideoSize;
      uniform vec2 uVideoTexel;

      in vec2 vTexCoord;
      out vec4 fragColor;

      float sampleLuma(sampler2D tex, vec2 uv) {
        vec3 rgb = texture(tex, uv).rgb;

        return dot(
          rgb,
          vec3(0.2126, 0.7152, 0.0722)
        );
      }

      vec4 textureGatherOffset(
        sampler2D tex,
        vec2 coord,
        ivec2 offset,
        int component
      ) {
        ivec2 size = textureSize(tex, 0);

        vec2 texel = 1.0 / vec2(size);
        vec2 p = coord + vec2(offset) * texel;

        vec2 halfTexel = texel * 0.5;

        float a = sampleLuma(
          tex,
          p + vec2(-halfTexel.x, -halfTexel.y)
        );

        float b = sampleLuma(
          tex,
          p + vec2(halfTexel.x, -halfTexel.y)
        );

        float c = sampleLuma(
          tex,
          p + vec2(halfTexel.x, halfTexel.y)
        );

        float d = sampleLuma(
          tex,
          p + vec2(-halfTexel.x, halfTexel.y)
        );

        return vec4(a, b, c, d);
      }
      ${source}

      void main() {
        vec3 original = texture(uVideo, vTexCoord).rgb;

        float originalLuma = dot(
          original,
          vec3(0.2126, 0.7152, 0.0722)
        );

        float enhancedLuma = hook().r;

        vec3 outputColor = original + vec3(enhancedLuma - originalLuma);

        fragColor = vec4(
          clamp(outputColor, 0.0, 1.0),
          1.0
        );
      }
    `;
  }

  private initializeUniforms() {
    const gl = this.gl;

    gl.useProgram(this.program);

    const names = [
      "uVideo",
      "ravu_zoom_lut3",
      "ravu_zoom_lut3_ar",
      "uVideoSize",
      "uVideoTexel",
    ];

    names.forEach((name, index) => {
      const location =
        gl.getUniformLocation(this.program, name);

      if (location) {
        this.uniforms.set(name, location);
      }
    });

    const textureUnits = [
      ["uVideo", 0],
      ["ravu_zoom_lut3", 1],
      ["ravu_zoom_lut3_ar", 2],
    ] as const;

    for (const [name, unit] of textureUnits) {
      const location = this.uniforms.get(name);

      if (location) {
        gl.uniform1i(location, unit);
      }
    }
  }

  render(video: HTMLVideoElement) {
    if (this.disposed) return;

    const gl = this.gl;

    if (!video.videoWidth || !video.videoHeight) {
      return;
    }

    gl.viewport(
      0,
      0,
      this.canvas.width,
      this.canvas.height
    );

    gl.useProgram(this.program);

    // Upload camera frame.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(
      gl.TEXTURE_2D,
      this.videoTexture
    );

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

    const sizeLocation =
      this.uniforms.get("uVideoSize");

    if (sizeLocation) {
      gl.uniform2f(
        sizeLocation,
        video.videoWidth,
        video.videoHeight
      );
    }

    const texelLocation =
      this.uniforms.get("uVideoTexel");

    if (texelLocation) {
      gl.uniform2f(
        texelLocation,
        1 / video.videoWidth,
        1 / video.videoHeight
      );
    }

    // Bind original camera frame.
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(
      gl.TEXTURE_2D,
      this.videoTexture
    );

    // Bind RAVU LUT 3.
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(
      gl.TEXTURE_2D,
      this.lut3Texture
    );

    // Bind RAVU LUT 3 aspect-ratio table.
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(
      gl.TEXTURE_2D,
      this.lut3ArTexture
    );

    gl.bindVertexArray(this.vao);

    gl.drawArrays(
      gl.TRIANGLE_STRIP,
      0,
      4
    );

    gl.bindVertexArray(null);

    gl.bindVertexArray(null);
  }

  dispose() {
    if (this.disposed) return;

    this.disposed = true;

    const gl = this.gl;

    gl.deleteTexture(this.videoTexture);
    gl.deleteBuffer(this.buffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteTexture(this.videoTexture);
    gl.deleteTexture(this.lut3Texture);
    gl.deleteProgram(this.program);
  }
}
