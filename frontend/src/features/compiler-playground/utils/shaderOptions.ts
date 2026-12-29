import { z } from "zod";
import { ShaderProgramOptionsSchema } from "./shaderProgramSchema";
import type { ShaderProgramOptions } from "./shaderOptionsSchema";

export * from "./shaderOptionsSchema";
export { createShaderExecutionPlan } from "./shaderExecutionPlan";
export type { ShaderExecutionPlan } from "./shaderExecutionPlan";

/** Parses the label-keyed WebGPU options document. */
export function parseShaderOptions(source: string): ShaderProgramOptions {
    let parsed: unknown;

    try {
        parsed = JSON.parse(source);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error("Invalid JSON in shader options: " + message);
    }

    const result = ShaderProgramOptionsSchema.safeParse(parsed);
    if (!result.success) {
        throw new Error("Invalid shader options:\n" + z.prettifyError(result.error));
    }

    return result.data;
}
