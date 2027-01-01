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

export interface MPVShader {
  passes: MPVShaderPass[];
}

export function parseMPVShader(input: string): MPVShader {
  const blocks: {
    directives: MPVDirective[];
    source: string[];
  }[] = [];

  let directives: MPVDirective[] = [];
  let source: string[] = [];

  const flush = () => {
    if (!directives.length && !source.length) return;

    blocks.push({
      directives,
      source,
    });

    directives = [];
    source = [];
  };

  for (const line of input.split(/\r?\n/)) {
    const match = line.match(
      /^\s*\/\/!\s*([A-Z_]+)(?:\s+(.*))?\s*$/
    );

    if (match) {
      if (source.some(value => value.trim())) {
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

  const passes: MPVShaderPass[] = [];

  for (const block of blocks) {
    const get = (name: string) =>
      block.directives.filter(d => d.name === name);

    const getFirst = (name: string) =>
      get(name)[0]?.args;

    const hooks = get("HOOK").map(d => d.args);
    
    // Ignore PARAM and TEXTURE blocks.
    if (!hooks.length) continue;

    if (!hooks.includes("LUMA")) {
      throw new Error(
        `Unsupported shader hook: ${hooks.join(", ")}. ` +
        "This renderer currently supports LUMA only."
      );
    }

    const bindings = get("BIND").map(d => d.args);

    for (const binding of bindings) {
      if (binding !== "HOOKED") {
        throw new Error(
          `Unsupported texture binding: ${binding}`
        );
      }
    }

    if (get("COMPUTE").length) {
      throw new Error(
        "Compute shaders are not supported by this renderer."
      );
    }

    if (get("WHEN").length) {
      throw new Error(
        "WHEN directives are not supported yet."
      );
    }

    if (get("WIDTH").length || get("HEIGHT").length) {
      throw new Error(
        "Custom WIDTH/HEIGHT directives are not supported yet."
      );
    }

    if (get("SAVE").length) {
      throw new Error(
        "Custom SAVE textures are not supported yet."
      );
    }

    const shaderSource = block.source.join("\n").trim();

    if (!shaderSource.includes("hook")) {
      throw new Error(
        "Shader block does not contain a hook() function."
      );
    }

    passes.push({
      description:
        getFirst("DESC") || `Shader ${passes.length + 1}`,

      hooks,
      bindings,
      save: getFirst("SAVE"),
      width: getFirst("WIDTH"),
      height: getFirst("HEIGHT"),
      when: getFirst("WHEN"),
      source: shaderSource,
    });
  }

  if (!passes.length) {
    throw new Error("No supported LUMA shader passes found.");
  }

  return { passes };
}
