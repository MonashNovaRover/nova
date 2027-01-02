
import {
  loadMPVShaders,
} from "./MPVShaderParser";

import {
  WebGLFilter,
} from "./WebGLFilter";

import type {
  MPVShaderPass,
} from "./MPVShaderParser";

export interface VideoFilter {
  name: string;
  enabled: boolean;
  shader: MPVShaderPass;
  textures?: Record<string, WebGLTexture>;
}

interface ActiveFilter {
  config: VideoFilter;
  instance: WebGLFilter;
}

function createEmbeddedLUTTexture(
  gl: WebGL2RenderingContext,
  texture: {
    name: string;
    size?: string;
    format?: string;
    filter?: string;
    data: string;
  }
): WebGLTexture {
  const dimensions = texture.size
    ?.trim()
    .split(/\s+/)
    .map(Number);

  if (
    !dimensions ||
    dimensions.length !== 2 ||
    !dimensions.every(
      n => Number.isInteger(n) && n > 0
    )
  ) {
    throw new Error(
      `Invalid LUT dimensions: ${texture.size}`
    );
  }

  const [width, height] = dimensions;

  const format = texture.format?.toLowerCase();

  const isFloat32Texture = format === "rgba32f";
  const isFloat16Texture = format === "rgba16f";

  if (!isFloat32Texture && !isFloat16Texture) {
    throw new Error(
      `Unsupported LUT format: ${texture.format}`
    );
  }

  const hex = texture.data.replace(/\s+/g, "");

  if (!/^[0-9a-f]+$/i.test(hex)) {
    throw new Error(
      `Invalid hexadecimal data in ${texture.name}.`
    );
  }

  const pixelCount = width * height * 4;

  // Source data may be float32 even when the GPU
  // destination format is rgba16f.
  const float32HexLength = pixelCount * 4 * 2;
  const float16HexLength = pixelCount * 2 * 2;

  let sourceIsFloat32: boolean;

  if (isFloat32Texture) {
    if (hex.length !== float32HexLength) {
      throw new Error(
        `Invalid LUT data for ${texture.name}. ` +
        `Expected ${float32HexLength} float32 hex characters, ` +
        `received ${hex.length}.`
      );
    }

    sourceIsFloat32 = true;
  } else {
    if (hex.length === float32HexLength) {
      // rgba16f GPU texture, float32 embedded source.
      sourceIsFloat32 = true;
    } else if (hex.length === float16HexLength) {
      // rgba16f GPU texture, float16 embedded source.
      sourceIsFloat32 = false;
    } else {
      throw new Error(
        `Invalid LUT data for ${texture.name}. ` +
        `Expected either ${float16HexLength} or ` +
        `${float32HexLength} hex characters, ` +
        `received ${hex.length}.`
      );
    }
  }

  const sourceBytesPerChannel = sourceIsFloat32 ? 4 : 2;
  const sourceBytes = pixelCount * sourceBytesPerChannel;

  const bytes = new Uint8Array(sourceBytes);

  for (let i = 0; i < sourceBytes; i++) {
    bytes[i] = parseInt(
      hex.substring(i * 2, i * 2 + 2),
      16
    );
  }

  let pixels: Float32Array | Uint16Array;

  if (sourceIsFloat32) {
    const view = new DataView(bytes.buffer);

    const values = new Float32Array(pixelCount);

    for (let i = 0; i < pixelCount; i++) {
      values[i] = view.getFloat32(i * 4, true);
    }

    pixels = values;
  } else {
    const view = new DataView(bytes.buffer);

    const values = new Uint16Array(pixelCount);

    for (let i = 0; i < pixelCount; i++) {
      values[i] = view.getUint16(i * 2, true);
    }

    pixels = values;
  }

  const gpuInternalFormat = isFloat32Texture
    ? gl.RGBA32F
    : gl.RGBA16F;

  const gpuType = sourceIsFloat32
    ? gl.FLOAT
    : gl.HALF_FLOAT;

  const filter =
    texture.filter?.toUpperCase() === "NEAREST"
      ? gl.NEAREST
      : gl.LINEAR;

  if (
    isFloat32Texture &&
    filter === gl.LINEAR &&
    !gl.getExtension("OES_texture_float_linear")
  ) {
    throw new Error(
      `Float32 linear filtering is unavailable for ${texture.name}.`
    );
  }

  const glTexture = gl.createTexture();

  if (!glTexture) {
    throw new Error(
      `Failed to allocate LUT: ${texture.name}`
    );
  }

  try {
    gl.bindTexture(gl.TEXTURE_2D, glTexture);

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      filter
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MAG_FILTER,
      filter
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

    // WebGL converts FLOAT input into the requested
    // RGBA16F storage format automatically.
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gpuInternalFormat,
      width,
      height,
      0,
      gl.RGBA,
      gpuType,
      pixels
    );

    const error = gl.getError();

    if (error !== gl.NO_ERROR) {
      throw new Error(
        `WebGL LUT upload failed for ${texture.name}: ${error}`
      );
    }

    return glTexture;
  } catch (error) {
    gl.deleteTexture(glTexture);
    throw error;
  } finally {
    gl.bindTexture(gl.TEXTURE_2D, null);
  }
}

async function loadBlueNoiseTexture(
  gl: WebGL2RenderingContext
): Promise<WebGLTexture> {
  const image = new Image();

  image.src = "/textures/BlueNoise64Tiled.png";

  await image.decode();

  const texture = gl.createTexture();

  if (!texture) {
    throw new Error("Failed to create blue-noise texture.");
  }

  gl.bindTexture(gl.TEXTURE_2D, texture);

  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);

  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGB8,
    gl.RGB,
    gl.UNSIGNED_BYTE,
    image
  );

  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);

  gl.bindTexture(gl.TEXTURE_2D, null);

  return texture;
}

export class VideoUpscaler {
  private gl: WebGL2RenderingContext;

  private videoTexture: WebGLTexture;

  private passthroughProgram: WebGLProgram;

  private vao: WebGLVertexArrayObject;
  private buffer: WebGLBuffer;

  private filters: ActiveFilter[] = [];

  private framebuffers: WebGLFramebuffer[] = [];
  private renderTextures: WebGLTexture[] = [];

  private targetWidth = 0;
  private targetHeight = 0;

  private frame = 0;
  private disposed = false;

  private ownedTextures: WebGLTexture[] = [];

  private constructor(
    private canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    videoTexture: WebGLTexture,
    passthroughProgram: WebGLProgram,
    vao: WebGLVertexArrayObject,
    buffer: WebGLBuffer,
  ) {
    this.gl = gl;
    this.videoTexture = videoTexture;
    this.passthroughProgram = passthroughProgram;
    this.vao = vao;
    this.buffer = buffer;
  }

  // --------------------------------------------------
  // CREATE
  // --------------------------------------------------

  static async create(
    canvas: HTMLCanvasElement,
    shaderFiles: string[],
    textureAssets: Record<string, WebGLTexture> = {},
  ): Promise<VideoUpscaler> {
    const gl = canvas.getContext("webgl2", {
      alpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      preserveDrawingBuffer: false,
      powerPreference: "high-performance",
    });

    if (!gl) {
      throw new Error("WebGL2 is unavailable.");
    }

    const floatColorBuffer = gl.getExtension(
      "EXT_color_buffer_float"
    );

    if (!floatColorBuffer) {
      throw new Error(
        "Floating-point framebuffer support is unavailable."
      );
    }

    const gatherExtension = gl.getExtension(
      "EXT_texture_gather"
    );

    const vao = gl.createVertexArray();
    const buffer = gl.createBuffer();
    const videoTexture = gl.createTexture();

    if (!vao || !buffer || !videoTexture) {
      throw new Error("WebGL resource allocation failed.");
    }

    // Fullscreen quad.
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
      gl.STATIC_DRAW,
    );

    gl.enableVertexAttribArray(0);

    gl.vertexAttribPointer(
      0,
      2,
      gl.FLOAT,
      false,
      16,
      0,
    );

    gl.enableVertexAttribArray(1);

    gl.vertexAttribPointer(
      1,
      2,
      gl.FLOAT,
      false,
      16,
      8,
    );

    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);

    // Camera texture.
    gl.bindTexture(
      gl.TEXTURE_2D,
      videoTexture,
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      gl.LINEAR,
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MAG_FILTER,
      gl.LINEAR,
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_WRAP_S,
      gl.CLAMP_TO_EDGE,
    );

    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_WRAP_T,
      gl.CLAMP_TO_EDGE,
    );

    // Passthrough shader.
    const passthroughProgram =
      this.createPassthroughProgram(gl);

    const instance = new VideoUpscaler(
      canvas,
      gl,
      videoTexture,
      passthroughProgram,
      vao,
      buffer,
    );

    try {
      const shaders = await loadMPVShaders(shaderFiles);

      // Load blue noise only if requested.
      const needsBlueNoise = shaders.some(shader =>
        shader.passes.some(pass =>
          pass.bindings.includes("blue_noise")
        )
      );

      if (needsBlueNoise && !textureAssets.blue_noise) {
        const blueNoise = await loadBlueNoiseTexture(gl);

        textureAssets = {
          ...textureAssets,
          blue_noise: blueNoise,
        };

        instance.ownedTextures.push(blueNoise);
      }

      // Share embedded LUTs between shader passes.
      const loadedTextures = new Map<string, WebGLTexture>();

      for (const shader of shaders) {
        for (const pass of shader.passes) {
          const textures: Record<string, WebGLTexture> = {};

          for (const texture of shader.textures) {
            let glTexture = loadedTextures.get(texture.name);

            if (!glTexture) {
              glTexture = textureAssets[texture.name];

              if (!glTexture) {
                glTexture = createEmbeddedLUTTexture(
                  gl,
                  texture
                );

                instance.ownedTextures.push(glTexture);
              }

              loadedTextures.set(texture.name, glTexture);
            }

            textures[texture.name] = glTexture;
          }

          // Resolve external texture bindings
          for (const binding of pass.bindings) {
            if (textures[binding]) continue;

            const glTexture = textureAssets[binding];

            if (glTexture) {
              textures[binding] = glTexture;
              continue;
            }

            if (binding.startsWith("ravu_zoom_lut")) {
              throw new Error(
                `Missing LUT texture asset: ${binding}`
              );
            }
          }

          instance.addFilter({
            name: pass.description,
            enabled: true,
            shader: pass,
            textures,
          });
        }
      }
      return instance;
    } catch (error) {
      instance.dispose();
      throw error;
    }
  }

  // --------------------------------------------------
  // PASSTHROUGH PROGRAM
  // --------------------------------------------------

  private static createPassthroughProgram(
    gl: WebGL2RenderingContext,
  ): WebGLProgram {
    const vertexSource = `#version 300 es
precision highp float;

layout(location = 0) in vec2 position;
layout(location = 1) in vec2 texCoord;

out vec2 vTexCoord;

void main() {
    vTexCoord = texCoord;
    gl_Position = vec4(position, 0.0, 1.0);
}
`;

    const fragmentSource = `#version 300 es
precision highp float;

in vec2 vTexCoord;

uniform sampler2D uVideo;

out vec4 fragColor;

void main() {
    fragColor = texture(uVideo, vTexCoord);
}
`;

    const compile = (
      type: number,
      source: string,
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
          gl.COMPILE_STATUS,
        )
      ) {
        const error = gl.getShaderInfoLog(shader);

        gl.deleteShader(shader);

        throw new Error(
          `Passthrough shader compilation failed:\n${error}`,
        );
      }

      return shader;
    };

    const vertexShader = compile(
      gl.VERTEX_SHADER,
      vertexSource,
    );

    const fragmentShader = compile(
      gl.FRAGMENT_SHADER,
      fragmentSource,
    );

    const program = gl.createProgram();

    if (!program) {
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);

      throw new Error(
        "Passthrough program allocation failed.",
      );
    }

    gl.attachShader(program, vertexShader);
    gl.attachShader(program, fragmentShader);

    gl.linkProgram(program);

    gl.deleteShader(vertexShader);
    gl.deleteShader(fragmentShader);

    if (
      !gl.getProgramParameter(
        program,
        gl.LINK_STATUS,
      )
    ) {
      const error = gl.getProgramInfoLog(program);

      gl.deleteProgram(program);

      throw new Error(
        `Passthrough linking failed:\n${error}`,
      );
    }

    gl.useProgram(program);

    const location = gl.getUniformLocation(
      program,
      "uVideo",
    );

    if (location !== null) {
      gl.uniform1i(location, 0);
    }

    return program;
  }

  // --------------------------------------------------
  // FILTER MANAGEMENT
  // --------------------------------------------------

  addFilter(filter: VideoFilter) {
    if (this.disposed) {
      throw new Error("Renderer has been disposed.");
    }

    if (
      this.filters.some(
        f => f.config.name === filter.name,
      )
    ) {
      throw new Error(
        `Filter "${filter.name}" already exists.`,
      );
    }

    const instance = WebGLFilter.create(
      this.gl,
      {
        name: filter.name,
        pass: filter.shader,
        textures: filter.textures,
      },
    );

    this.filters.push({
      config: filter,
      instance,
    });
  }

  removeFilter(name: string) {
    const index = this.filters.findIndex(
      f => f.config.name === name,
    );

    if (index === -1) return;

    this.filters[index].instance.dispose();

    this.filters.splice(index, 1);
  }

  setFilterEnabled(
    name: string,
    enabled: boolean,
  ) {
    const filter = this.filters.find(
      f => f.config.name === name,
    );

    if (filter) {
      filter.config.enabled = enabled;
    }
  }

  getFilters(): VideoFilter[] {
    return this.filters.map(
      f => f.config,
    );
  }

  // --------------------------------------------------
  // FRAMEBUFFER MANAGEMENT
  // --------------------------------------------------

  private ensureTargets(
    width: number,
    height: number,
  ) {
    if (
      width === this.targetWidth &&
      height === this.targetHeight &&
      this.framebuffers.length === 2
    ) {
      return;
    }

    const gl = this.gl;

    this.destroyTargets();

    this.targetWidth = width;
    this.targetHeight = height;

    try {
      for (let i = 0; i < 2; i++) {
        const texture = gl.createTexture();
        const framebuffer = gl.createFramebuffer();

        if (!texture || !framebuffer) {
          if (texture) gl.deleteTexture(texture);
          if (framebuffer) gl.deleteFramebuffer(framebuffer);

          throw new Error(
            "Framebuffer allocation failed.",
          );
        }

        gl.bindTexture(
          gl.TEXTURE_2D,
          texture,
        );

        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_MIN_FILTER,
          gl.LINEAR,
        );

        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_MAG_FILTER,
          gl.LINEAR,
        );

        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_WRAP_S,
          gl.CLAMP_TO_EDGE,
        );

        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_WRAP_T,
          gl.CLAMP_TO_EDGE,
        );

        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA16F,
          width,
          height,
          0,
          gl.RGBA,
          gl.HALF_FLOAT,
          null,
        );

        gl.bindFramebuffer(
          gl.FRAMEBUFFER,
          framebuffer,
        );

        gl.framebufferTexture2D(
          gl.FRAMEBUFFER,
          gl.COLOR_ATTACHMENT0,
          gl.TEXTURE_2D,
          texture,
          0,
        );

        const status = gl.checkFramebufferStatus(
          gl.FRAMEBUFFER,
        );

        if (status !== gl.FRAMEBUFFER_COMPLETE) {
          gl.deleteTexture(texture);
          gl.deleteFramebuffer(framebuffer);

          throw new Error(
            `Incomplete framebuffer: ${status}`,
          );
        }

        this.renderTextures.push(texture);
        this.framebuffers.push(framebuffer);
      }
    } catch (error) {
      this.destroyTargets();
      throw error;
    } finally {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, null);
    }
  }

  private destroyTargets() {
    const gl = this.gl;

    for (const texture of this.renderTextures) {
      gl.deleteTexture(texture);
    }

    for (const framebuffer of this.framebuffers) {
      gl.deleteFramebuffer(framebuffer);
    }

    this.renderTextures = [];
    this.framebuffers = [];

    this.targetWidth = 0;
    this.targetHeight = 0;
  }

  // --------------------------------------------------
  // ORIGINAL CAMERA RENDERING
  // --------------------------------------------------

  private drawOriginal() {
    const gl = this.gl;

    gl.bindFramebuffer(
      gl.FRAMEBUFFER,
      null,
    );

    gl.viewport(
      0,
      0,
      this.canvas.width,
      this.canvas.height,
    );

    gl.useProgram(this.passthroughProgram);

    gl.activeTexture(gl.TEXTURE0);

    gl.bindTexture(
      gl.TEXTURE_2D,
      this.videoTexture,
    );

    gl.bindVertexArray(this.vao);

    gl.drawArrays(
      gl.TRIANGLE_STRIP,
      0,
      4,
    );

    gl.bindVertexArray(null);
  }

  // --------------------------------------------------
  // MAIN RENDER LOOP
  // --------------------------------------------------

  render(video: HTMLVideoElement) {
    if (this.disposed) return;

    if (
      !video.videoWidth ||
      !video.videoHeight
    ) {
      return;
    }

    const gl = this.gl;

    const width = this.canvas.width;
    const height = this.canvas.height;

    if (!width || !height) return;

    // Upload camera frame.
    gl.activeTexture(gl.TEXTURE0);

    gl.bindTexture(
      gl.TEXTURE_2D,
      this.videoTexture,
    );

    gl.pixelStorei(
      gl.UNPACK_FLIP_Y_WEBGL,
      true,
    );

    gl.pixelStorei(
      gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL,
      false,
    );

    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      video,
    );

    const activeFilters = this.filters.filter(
      f => f.config.enabled,
    );

    // No filters: original camera.
    if (!activeFilters.length) {
      this.drawOriginal();
      this.frame++;
      return;
    }

    // Allocate output targets.
    this.ensureTargets(width, height);

    gl.bindVertexArray(this.vao);

    let input = this.videoTexture;

    let inputWidth = video.videoWidth;
    let inputHeight = video.videoHeight;

    // Execute filters in order.
    for (
      let i = 0;
      i < activeFilters.length;
      i++
    ) {
      const filter = activeFilters[i];

      const isLast =
        i === activeFilters.length - 1;

      // Alternate framebuffer targets.
      const targetIndex = i % 2;

      const output = isLast
        ? null
        : this.framebuffers[targetIndex];

      filter.instance.render({
        input,
        output,
        width,
        height,
        inputWidth,
        inputHeight,
        frame: this.frame,
        textures: filter.config.textures ?? {},
      });

      // The next filter samples the preceding result.
      if (!isLast) {
        input = this.renderTextures[targetIndex];
        inputWidth = width;
        inputHeight = height;
      }
    }

    gl.bindVertexArray(null);

    gl.bindFramebuffer(
      gl.FRAMEBUFFER,
      null,
    );

    this.frame++;
  }

  // --------------------------------------------------
  // CLEANUP
  // --------------------------------------------------

  dispose() {
    if (this.disposed) return;

    this.disposed = true;

    const gl = this.gl;

    for (const filter of this.filters) {
      filter.instance.dispose();
    }

    this.filters = [];

    this.destroyTargets();

    gl.deleteTexture(this.videoTexture);

    gl.deleteProgram(
      this.passthroughProgram,
    );

    gl.deleteBuffer(this.buffer);

    gl.deleteVertexArray(this.vao);

    // Delete textures created from embedded shader data.
    for (const texture of this.ownedTextures) {
      gl.deleteTexture(texture);
    }

    this.ownedTextures = [];
  }
}
