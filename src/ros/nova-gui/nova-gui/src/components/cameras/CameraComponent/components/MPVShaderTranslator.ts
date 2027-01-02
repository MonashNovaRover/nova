import type { MPVShaderPass } from "./MPVShaderParser";

export interface ShaderTranslation {
  fragmentSource: string;
  uniforms: string[];
  samplers: string[];
  isLumaPass: boolean;
}

const VERTEX_SOURCE = `#version 300 es
precision highp float;

layout(location = 0) in vec2 position;
layout(location = 1) in vec2 texCoord;

out vec2 vTexCoord;

void main() {
    vTexCoord = texCoord;
    gl_Position = vec4(position, 0.0, 1.0);
}
`;

export class MPVShaderTranslator {
  static getVertexSource(): string {
    return VERTEX_SOURCE;
  }

  static translate(
    pass: MPVShaderPass
  ): ShaderTranslation {
    if (!pass.source.trim()) {
      throw new Error("Shader source is empty.");
    }

    if (pass.compute) {
      throw new Error(
        "MPV compute shaders cannot run as WebGL2 fragment shaders."
      );
    }

    return pass.type === "standalone"
      ? this.translateStandalone(pass)
      : this.translateMPV(pass);
  }

  private static translateMPV(
    pass: MPVShaderPass
  ): ShaderTranslation {
    if (
      !pass.hooks.length ||
      !pass.hooks.some(h => ["MAIN", "LUMA", "SCALED", "CHROMA"].includes(h))
    ) {
      throw new Error("Unsupported MPV shader hook.");
    }

    let source = this.preprocessGLSL(pass.source);
    const isLumaPass = pass.hooks.includes("LUMA");

    // Reject features that require compute or unsupported
    // MPV-specific execution infrastructure.
    const unsupported = [
      /\bgl_GlobalInvocationID\b/,
      /\bgl_WorkGroupID\b/,
      /\bgl_LocalInvocationID\b/,
      /\bgl_LocalInvocationIndex\b/,
      /\bgl_WorkGroupSize\b/,
      /\bimageStore\b/,
      /\bshared\b/,
      /\bbarrier\s*\(/,
    ];

    if (unsupported.some(pattern => pattern.test(source))) {
      throw new Error(
        "This MPV shader uses compute-only functionality."
      );
    }

    const samplers = [
      "uHooked",
      ...pass.bindings
        .filter(name => name !== "HOOKED")
        .map(name => name),
    ];

    // Replace MPV input references.
    const replacements: [RegExp, string][] = [
      [/\bHOOKED_raw\b/g, "uHooked"],
      [/\bHOOKED_pos\b/g, "vTexCoord"],
      [/\bHOOKED_size\b/g, "uHookedSize"],
      [/\bHOOKED_pt\b/g, "uHookedTexel"],
      [/\bHOOKED_mul\b/g, "vec4(1.0)"],
    ];

    for (const [pattern, replacement] of replacements) {
      source = source.replace(pattern, replacement);
    }

    // MPV sampling helpers.
    const macros = `
    #define HOOKED_tex(pos) texture(uHooked, pos)
    #define HOOKED_texOff(offset) texture(uHooked, vTexCoord + vec2(offset) * uHookedTexel)
    #define HOOKED_texelFetch(pos) texelFetch(uHooked, ivec2(pos), 0)
    #define HOOKED_map(pos) ((vec2(pos) + vec2(0.5)) / uOutputSize)

    vec4 hookedGatherOffset(vec2 pos, ivec2 offset) {
        ivec2 size = ivec2(uHookedSize);

        // Match GLSL textureGatherOffset's 2x2 footprint.
        ivec2 base = ivec2(floor(pos * uHookedSize - 0.5));

        ivec2 p = base + offset;

        ivec2 p00 = clamp(
            p + ivec2(0, 1),
            ivec2(0),
            size - 1
        );

        ivec2 p10 = clamp(
            p + ivec2(1, 1),
            ivec2(0),
            size - 1
        );

        ivec2 p01 = clamp(
            p + ivec2(1, 0),
            ivec2(0),
            size - 1
        );

        ivec2 p11 = clamp(
            p + ivec2(0, 0),
            ivec2(0),
            size - 1
        );

        return vec4(
            texelFetch(uHooked, p00, 0).r,
            texelFetch(uHooked, p10, 0).r,
            texelFetch(uHooked, p01, 0).r,
            texelFetch(uHooked, p11, 0).r
        );
    }

    #define textureGatherOffset(tex, pos, offset, component) hookedGatherOffset(pos, offset)
    `;

    const samplerDeclarations = [
      "uniform sampler2D uHooked;",
      ...samplers
        .filter(name => name !== "uHooked")
        .map(name => `uniform sampler2D ${name};`),
    ].join("\n");

    const header = `#version 300 es

precision highp float;
precision highp int;

in vec2 vTexCoord;
out vec4 fragColor;

uniform vec2 uHookedSize;
uniform vec2 uHookedTexel;
uniform vec2 uOutputSize;
uniform bool uLumaPass;

${samplerDeclarations}

${macros}
`;

    // Require the original MPV hook entry point.
    if (!/\bvec4\s+hook\s*\(/.test(source)) {
      throw new Error(
        "MPV fragment shader must define vec4 hook()."
      );
    }

    const fragmentSource = `${header}

${source}

void main() {
    vec4 enhanced = hook();

    if (uLumaPass) {
        vec3 original = texture(uHooked, vTexCoord).rgb;

        float originalLuma = dot(
            original,
            vec3(0.2126, 0.7152, 0.0722)
        );

        float enhancedLuma = enhanced.r;

        vec3 color = original;

        if (originalLuma > 0.00001) {
            color *= enhancedLuma / originalLuma;
        } else {
            color = vec3(enhancedLuma);
        }

        fragColor = vec4(color, 1.0);
    } else {
        fragColor = enhanced;
    }
}
`;

    return {
      fragmentSource,
      uniforms: [
        "uHookedSize",
        "uHookedTexel",
        "uOutputSize",
        "uLumaPass",
      ],
      samplers,
      isLumaPass
    };
  }

private static translateStandalone(
  pass: MPVShaderPass
): ShaderTranslation {
  let source = this.preprocessGLSL(pass.source);

  // Avoid collision with GLSL's built-in sample-related names.
  source = source.replace(
    /\bvec4\s+sample\s*\(/,
    "vec4 debandSample("
  );

  if (!/\bvec4\s+debandSample\s*\(/.test(source)) {
    throw new Error(
      "Standalone shader must define vec4 sample(sampler2D, vec2, vec2)."
    );
  }

  const fragmentSource = `#version 300 es

precision highp float;
precision highp int;

in vec2 vTexCoord;
out vec4 fragColor;

uniform sampler2D uInput;
uniform vec2 image_size;
uniform vec2 uInputSize;
uniform vec4 cmul;
uniform float random;

${source}

void main() {
    fragColor = debandSample(
        uInput,
        vTexCoord,
        uInputSize
    );
}
`;

  return {
    fragmentSource,
    uniforms: [
      "image_size",
      "uInputSize",
      "cmul",
      "random",
    ],
    samplers: ["uInput"],
    isLumaPass: false,
  };
}

private static preprocessGLSL(source: string): string {
  // Remove UTF-8 BOM if present.
  source = source.replace(/^\uFEFF/, "");

  // Remove any existing GLSL version declaration.
  // The translator supplies #version 300 es itself.
  source = source.replace(
    /^\s*#version[^\n]*\n?/gm,
    ""
  );

  // Remove leading whitespace before the shader source.
  source = source.trimStart();

  return source;
}
}
