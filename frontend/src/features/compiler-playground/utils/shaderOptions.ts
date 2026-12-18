export type ShaderDrawMode = "point-list" | "line-list" | "line-strip" | "triangle-list" | "triangle-strip";

export interface ShaderOptions {
    draw_count: number;
    draw_mode: ShaderDrawMode;
}

export const DEFAULT_SHADER_OPTIONS: ShaderOptions = {
    draw_count: 4,
    draw_mode: "triangle-strip"
};

const DRAW_MODES: readonly ShaderDrawMode[] = [
    "point-list",
    "line-list",
    "line-strip",
    "triangle-list",
    "triangle-strip"
];

/**
 * Parses and validates the JSON configuration used by the shader editor.
 * Only the supported options are accepted; no user-provided code is evaluated.
 */
export function parseShaderOptions(source: string): ShaderOptions {
    let parsed: unknown;
    try {
        parsed = JSON.parse(source);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error(`Invalid JSON in shader options: ${message}`);
    }

    if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) {
        throw new Error('Shader options must be a JSON object, for example { "draw_count": 4, "draw_mode": "triangle-strip" }.');
    }

    const values = parsed as Record<string, unknown>;
    for (const key of Object.keys(values)) {
        if (key !== "draw_count" && key !== "draw_mode") {
            throw new Error(`Unknown shader option "${key}".`);
        }
    }

    const drawCount = Object.prototype.hasOwnProperty.call(values, "draw_count")
        ? values.draw_count
        : DEFAULT_SHADER_OPTIONS.draw_count;
    if (typeof drawCount !== "number" || !Number.isSafeInteger(drawCount) || drawCount < 0 || drawCount > 1_000_000) {
        throw new Error("draw_count must be an integer between 0 and 1,000,000.");
    }

    const drawMode = Object.prototype.hasOwnProperty.call(values, "draw_mode")
        ? values.draw_mode
        : DEFAULT_SHADER_OPTIONS.draw_mode;
    if (typeof drawMode !== "string" || !DRAW_MODES.includes(drawMode as ShaderDrawMode)) {
        throw new Error(`draw_mode must be one of: ${DRAW_MODES.join(", ")}.`);
    }

    return {
        draw_count: drawCount,
        draw_mode: drawMode as ShaderDrawMode
    };
}
