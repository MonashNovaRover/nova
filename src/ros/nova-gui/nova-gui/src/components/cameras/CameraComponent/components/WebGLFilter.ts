import type { MPVShaderPass } from "./MPVShaderParser";
import {
  MPVShaderTranslator,
} from "./MPVShaderTranslator";

export interface WebGLFilterOptions {
  name: string;
  pass: MPVShaderPass;
  textures?: Record<string, WebGLTexture>;
}

export interface WebGLFilterRenderOptions {
  inputWidth?: number;
  inputHeight?: number;
  input: WebGLTexture;
  output: WebGLFramebuffer | null;

  width: number;
  height: number;

  frame?: number;

  textures?: Record<string, WebGLTexture>;
}

export class WebGLFilter {
  private program: WebGLProgram;

  private uniforms = new Map<
    string,
    WebGLUniformLocation
  >();

  private samplers: string[];

  private disposed = false;
  private isLumaPass: boolean;

  readonly name: string;

  private constructor(
    private gl: WebGL2RenderingContext,
    options: WebGLFilterOptions,
    program: WebGLProgram,
    samplers: string[],
    isLumaPass: boolean
  ) {
    this.name = options.name;
    this.program = program;
    this.samplers = samplers;
    this.isLumaPass = isLumaPass;
  }

  static create(
    gl: WebGL2RenderingContext,
    options: WebGLFilterOptions
  ): WebGLFilter {
    const translation = MPVShaderTranslator.translate(options.pass);

    const vertexShader = this.compileShader(
      gl,
      gl.VERTEX_SHADER,
      MPVShaderTranslator.getVertexSource()
    );

    const fragmentShader = this.compileShader(
      gl,
      gl.FRAGMENT_SHADER,
      translation.fragmentSource
    );

    const program = gl.createProgram();

    if (!program) {
      gl.deleteShader(vertexShader);
      gl.deleteShader(fragmentShader);

      throw new Error(
        `Unable to create program for ${options.name}.`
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
        gl.LINK_STATUS
      )
    ) {
      const error = gl.getProgramInfoLog(program);

      gl.deleteProgram(program);

      throw new Error(
        `${options.name} linking failed:\n${error}`
      );
    }

    const filter = new WebGLFilter(
      gl,
      options,
      program,
      translation.samplers
    );

    filter.initializeUniforms(
      translation.uniforms
    );

    return filter;
  }

  private static compileShader(
    gl: WebGL2RenderingContext,
    type: number,
    source: string
  ): WebGLShader {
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
  }

  private initializeUniforms(
    extraUniforms: string[]
  ) {
    const gl = this.gl;

    gl.useProgram(this.program);

    const names = new Set([
      ...extraUniforms,
      ...this.samplers,
      "uInput",
      "uHooked",
      "image_size",
      "uInputSize",
      "uHookedSize",
      "uHookedTexel",
      "uOutputSize",
      "uLumaPass",
      "cmul",
      "random",
    ]);

    for (const name of names) {
      const location = gl.getUniformLocation(
        this.program,
        name
      );

      if (location !== null) {
        this.uniforms.set(name, location);
      }
    }

    let unit = 0;

    for (const name of this.samplers) {
      const location = this.uniforms.get(name);

      if (location === undefined) continue;

      gl.uniform1i(location, unit);
      unit++;
    }
  }

  render(options: WebGLFilterRenderOptions) {
    if (this.disposed) return;

    const gl = this.gl;

    const {
      input,
      output,
      width,
      height,
      frame = 0,
      textures = {},
    } = options;

    const sourceWidth = options.inputWidth ?? width;
    const sourceHeight = options.inputHeight ?? height;

    gl.bindFramebuffer(
      gl.FRAMEBUFFER,
      output
    );

    gl.viewport(0, 0, width, height);

    gl.useProgram(this.program);

    // Bind the primary input texture.
    const primaryName =
      this.samplers.includes("uHooked")
        ? "uHooked"
        : "uInput";

    this.bindTexture(primaryName, input);

    const lumaLocation = this.uniforms.get("uLumaPass");

    if (lumaLocation !== undefined) {
      gl.uniform1i(
        lumaLocation,
        this.isLumaPass ? 1 : 0
      );
    }

    if (lumaLocation) {
      gl.uniform1i(lumaLocation, this.isLumaPass ? 1 : 0);
    }

    // Bind additional LUTs and declared textures.
    for (const name of this.samplers) {
      if (
        name === "uHooked" ||
        name === "uInput"
      ) {
        continue;
      }

      const texture = textures[name];

      if (!texture) {
        throw new Error(
          `Missing texture "${name}" for filter "${this.name}".`
        );
      }

      this.bindTexture(name, texture);
    }

    // Input texture dimensions.
    this.setVec2("image_size", sourceWidth, sourceHeight);
    this.setVec2("uInputSize", sourceWidth, sourceHeight);
    this.setVec2("uHookedSize", sourceWidth, sourceHeight);
    this.setVec2("uHookedTexel", 1 / sourceWidth, 1 / sourceHeight);

    // Output dimensions.
    this.setVec2("uOutputSize", width, height);

    // Debanding shader parameters.
    this.setVec4(
      "cmul",
      1,
      1,
      1,
      1
    );

    // Stable but changing seed for each frame.
    this.setFloat(
      "random",
      this.randomSeed(frame)
    );

    // Full-screen triangle strip.
    gl.drawArrays(
      gl.TRIANGLE_STRIP,
      0,
      4
    );
  }

  private bindTexture(
    name: string,
    texture: WebGLTexture
  ) {
    const gl = this.gl;

    const samplerIndex = this.samplers.indexOf(name);

    if (samplerIndex === -1) {
      throw new Error(
        `Unknown sampler: ${name}`
      );
    }

    gl.activeTexture(gl.TEXTURE0 + samplerIndex);

    gl.bindTexture(
      gl.TEXTURE_2D,
      texture
    );
  }

  private setVec2(
    name: string,
    x: number,
    y: number
  ) {
    const location = this.uniforms.get(name);

    if (location !== undefined) {
      this.gl.uniform2f(location, x, y);
    }
  }

  private setVec4(
    name: string,
    x: number,
    y: number,
    z: number,
    w: number
  ) {
    const location = this.uniforms.get(name);

    if (location !== undefined) {
      this.gl.uniform4f(
        location,
        x,
        y,
        z,
        w
      );
    }
  }

  private setFloat(
    name: string,
    value: number
  ) {
    const location = this.uniforms.get(name);

    if (location !== undefined) {
      this.gl.uniform1f(location, value);
    }
  }

  private randomSeed(frame: number): number {
    const value = Math.sin(
      frame * 12.9898 + 78.233
    ) * 43758.5453;

    return value - Math.floor(value);
  }

  dispose() {
    if (this.disposed) return;

    this.disposed = true;

    this.gl.deleteProgram(this.program);

    this.uniforms.clear();
  }
}
