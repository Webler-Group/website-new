import { z } from "zod";

const DRAW_MODES = ["point-list", "line-list", "line-strip", "triangle-list", "triangle-strip"] as const;
const RESOLUTION_SCALES = [2, 1, 0.5, 0.25, 0.125] as const;
const DRAW_COUNT_ERROR = "draw_count must be an integer between 0 and 1,000,000.";
const RESOLUTION_SCALE_ERROR = `resolution_scale must be one of: ${RESOLUTION_SCALES.map(scale => `${scale}x`).join(", ")}.`;

const shaderOptionsSchema = z.strictObject({
    draw_count: z
        .int({ error: DRAW_COUNT_ERROR })
        .min(0, { error: DRAW_COUNT_ERROR })
        .max(1_000_000, { error: DRAW_COUNT_ERROR })
        .default(4),
    draw_mode: z
        .enum(DRAW_MODES, { error: `draw_mode must be one of: ${DRAW_MODES.join(", ")}.` })
        .default("triangle-strip"),
    resolution_scale: z
        .number()
        .refine(
            value => RESOLUTION_SCALES.includes(value as (typeof RESOLUTION_SCALES)[number]),
            { error: RESOLUTION_SCALE_ERROR }
        )
        .default(1)
}, {
    error: issue => issue.code === "unrecognized_keys"
        ? `Unknown shader option ${issue.keys.map(key => `"${key}"`).join(", ")}.`
        : 'Shader options must be a JSON object, for example { "draw_count": 4, "draw_mode": "triangle-strip" }.'
});

export type ShaderOptions = z.infer<typeof shaderOptionsSchema>;
export type ShaderDrawMode = ShaderOptions["draw_mode"];

export const DEFAULT_SHADER_OPTIONS: ShaderOptions = shaderOptionsSchema.parse({});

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

    const result = shaderOptionsSchema.safeParse(parsed);
    if (!result.success) {
        throw new Error(result.error.issues.map(issue => issue.message).join("\n"));
    }
    return result.data;
}
