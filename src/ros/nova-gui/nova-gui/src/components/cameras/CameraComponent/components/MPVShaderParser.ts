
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
  source: string;
}

export interface MPVShaderTexture {
  name: string;
  size?: string;
  format?: string;
  filter?: string;
}

export interface MPVShader {
  passes: MPVShaderPass[];
  textures: MPVShaderTexture[];
}

export function parseMPVShader(input: string): MPVShader {
  if (typeof input !== "string") {
    throw new Error("MPV shader input must be a string.");
  }

  const lines = input.replace(/^\uFEFF/, "").split(/\r?\n/);

  const passes: MPVShaderPass[] = [];
  const textures: MPVShaderTexture[] = [];

  let directives: MPVDirective[] = [];
  let source: string[] = [];

  const flush = () => {
    if (!directives.length) {
      source = [];
      return;
    }

    const get = (name: string) =>
      directives.filter(d => d.name === name);

    const first = (name: string) =>
      get(name)[0]?.args;

    // Handle texture declarations independently.
    const textureName = first("TEXTURE");

    if (textureName) {
      textures.push({
        name: textureName,
        size: first("SIZE"),
        format: first("FORMAT"),
        filter: first("FILTER"),
      });
    }

    const hooks = get("HOOK").map(d => d.args);

    if (hooks.length) {
      if (!hooks.includes("LUMA")) {
        throw new Error(
          `Unsupported shader hook: ${hooks.join(", ")}`
        );
      }

      if (get("COMPUTE").length) {
        throw new Error("Compute shaders are not supported.");
      }

      const bindings = get("BIND").map(d => d.args);

      const shaderSource = source.join("\n").trim();

      if (!/\bvec4\s+hook\s*\(/.test(shaderSource)) {
        throw new Error("Missing vec4 hook() function.");
      }

      passes.push({
        description: first("DESC") || `Shader ${passes.length + 1}`,
        hooks,
        bindings,
        save: first("SAVE"),
        width: first("WIDTH"),
        height: first("HEIGHT"),
        when: first("WHEN"),
        source: shaderSource,
      });
    }

    directives = [];
    source = [];
  };

  for (const line of lines) {
    const match = line.match(
      /^\s*\/\/!\s*([A-Z][A-Z0-9_]*)(?:\s+(.*))?\s*$/
    );

    if (match) {
      // Start a new block after GLSL source.
      if (source.some(line => line.trim())) {
        flush();
      }

      directives.push({
        name: match[1],
        args: (match[2] || "").trim(),
      });
    } else {
      source.push(line);
    }
  }

  flush();

  if (!passes.length) {
    throw new Error("No MPV shader passes found.");
  }

  // Validate bindings after collecting ALL texture declarations.
  for (const pass of passes) {
    for (const binding of pass.bindings) {
      if (
        binding !== "HOOKED" &&
        !textures.some(texture => texture.name === binding) &&
        !binding.startsWith("ravu_zoom_lut")
      ) {
        throw new Error(`Unresolved texture binding: ${binding}`);
      }
    }
  }

  return { passes, textures };
}
