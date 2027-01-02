export interface MPVDirective {
  name: string;
  args: string;
}

export interface MPVShaderPass {
  description: string;
  hooks: string[];
  bindings: string[];
  save?: string;
  width?: string;
  height?: string;
  when?: string;
  compute?: string;
  source: string;
  type: "mpv" | "standalone";
}

export interface MPVShaderTexture {
  name: string;
  size?: string;
  format?: string;
  filter?: string;
  data: string;
}

export interface MPVShader {
  passes: MPVShaderPass[];
  textures: MPVShaderTexture[];
}

const DIRECTIVE_REGEX =
  /^\s*\/\/!\s*([A-Z][A-Z0-9_]*)(?:\s+(.*))?\s*$/;

function parseSize(value?: string): void {
  if (!value) return;

  if (!/^\d+\s+\d+$/.test(value)) {
    throw new Error(`Invalid texture size: ${value}`);
  }
}

export function parseMPVShader(input: string): MPVShader {
  if (typeof input !== "string" || !input.trim()) {
    throw new Error("Shader input is empty.");
  }

  const lines = input
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/);

  const passes: MPVShaderPass[] = [];
  const textures: MPVShaderTexture[] = [];

  let directives: MPVDirective[] = [];
  let source: string[] = [];

  let currentTexture: MPVShaderTexture | null = null;
  let readingTextureData = false;

  const flushPass = () => {
    if (!directives.some(d => d.name === "HOOK")) {
      directives = [];
      source = [];
      return;
    }

    const get = (name: string) =>
      directives.filter(d => d.name === name);

    const first = (name: string) =>
      get(name)[0]?.args;

    const hooks = get("HOOK").map(d => d.args);

    const unsupported = hooks.filter(
      hook => !["MAIN", "LUMA", "SCALED", "CHROMA"].includes(hook)
    );

    if (unsupported.length) {
      throw new Error(
        `Unsupported shader hooks: ${unsupported.join(", ")}`
      );
    }

    if (first("COMPUTE")) {
      throw new Error(
        "Compute shaders require a separate compute renderer."
      );
    }

    const shaderSource = source.join("\n").trim();

    if (!shaderSource) {
      throw new Error(
        `Missing source for ${first("DESC") || "MPV shader"}.`
      );
    }

    if (!/\bvec4\s+hook\s*\(/.test(shaderSource)) {
      throw new Error(
        `Missing vec4 hook() in ${first("DESC") || "MPV shader"}.`
      );
    }

    passes.push({
      description:
        first("DESC") || `Shader ${passes.length + 1}`,
      hooks,
      bindings: get("BIND").map(d => d.args),
      save: first("SAVE"),
      width: first("WIDTH"),
      height: first("HEIGHT"),
      when: first("WHEN"),
      source: shaderSource,
      type: "mpv",
    });

    directives = [];
    source = [];
  };

  const flushTexture = () => {
    if (!currentTexture) return;

    parseSize(currentTexture.size);

    if (!currentTexture.name) {
      throw new Error("Embedded texture has no name.");
    }

    if (!currentTexture.size || !currentTexture.format) {
      throw new Error(
        `Texture ${currentTexture.name} is missing SIZE or FORMAT.`
      );
    }

    if (!currentTexture.data) {
      throw new Error(
        `Texture ${currentTexture.name} has no embedded data.`
      );
    }

    const supportedFormats = [
      "rgba16f",
      "rgba32f",
    ];

    if (!supportedFormats.includes(currentTexture.format)) {
      throw new Error(
        `Unsupported texture format: ${currentTexture.format}`
      );
    }

    textures.push(currentTexture);
    currentTexture = null;
    readingTextureData = false;
  };

  for (const line of lines) {
    const match = line.match(DIRECTIVE_REGEX);

    if (match) {
      const name = match[1];
      const args = (match[2] || "").trim();

      // A new texture begins a separate declaration.
      if (name === "TEXTURE") {
        flushPass();
        flushTexture();

        currentTexture = {
          name: args,
          data: "",
        };

        continue;
      }

      // Texture metadata and data.
      if (currentTexture) {
        switch (name) {
          case "SIZE":
            currentTexture.size = args;
            break;

          case "FORMAT":
            currentTexture.format = args;
            break;

          case "FILTER":
            currentTexture.filter = args;
            readingTextureData = true;
            break;

          default:
            throw new Error(
              `Unexpected directive ${name} inside texture ${currentTexture.name}.`
            );
        }

        continue;
      }

      // A new hook starts a new executable pass.
      if (name === "HOOK") {
        if (
          directives.some(d => d.name === "HOOK") &&
          source.some(line => line.trim())
        ) {
          flushPass();
        }
      }

      directives.push({ name, args });
      continue;
    }

    // Embedded hexadecimal texture data.
    if (currentTexture && readingTextureData) {
      const value = line.replace(/\s+/g, "");

      if (!value) continue;

      if (!/^[0-9a-f]+$/i.test(value)) {
        throw new Error(
          `Invalid hexadecimal data in texture ${currentTexture.name}.`
        );
      }

      currentTexture.data += value;
      continue;
    }

    // Ordinary GLSL source.
    if (!currentTexture) {
      source.push(line);
    }
  }

  flushPass();
  flushTexture();

  // Standalone GLSL is supported only when the file
  // contains neither MPV passes nor embedded textures.
  if (!passes.length && !textures.length) {
    const standaloneSource = input
      .replace(/^\uFEFF/, "")
      .trim();

    passes.push({
      description: "Standalone GLSL shader",
      hooks: ["MAIN"],
      bindings: ["HOOKED"],
      source: standaloneSource,
      type: "standalone",
    });
  }

  // Validate declared texture bindings
  for (const pass of passes) {
    for (const binding of pass.bindings) {
      if (
        binding === "HOOKED" ||
        binding === "MAIN" ||
        binding === "blue_noise" ||
        textures.some(t => t.name === binding) ||
        binding.startsWith("ravu_zoom_lut")
      ) {
        continue;
      }

      throw new Error(
        `Unresolved texture binding "${binding}" in ${pass.description}.`
      );
    }
  }

  return { passes, textures };
}

/**
 * Loads multiple MPV or standalone GLSL shader files.
 */
export async function loadMPVShaders(
  files: string[]
): Promise<MPVShader[]> {
  return Promise.all(
    files.map(async file => {
      const response = await fetch(file);

      if (!response.ok) {
        throw new Error(
          `Failed loading ${file}: HTTP ${response.status}`
        );
      }

      const source = await response.text();

      if (/^\s*<!doctype html/i.test(source)) {
        throw new Error(
          `${file} returned HTML instead of shader source.`
        );
      }

      return parseMPVShader(source);
    })
  );
}
