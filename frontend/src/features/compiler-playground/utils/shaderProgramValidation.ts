import { z } from "zod";
import type {
    ProgramCommand,
    ProgramEntry,
    ProgramEntryKind,
    ShaderProgramOptions
} from "./shaderOptionsSchema";

type IssuePath = (string | number)[];
type RefinementContext = z.RefinementCtx;

function expectEntry(
    entries: Record<string, ProgramEntry>,
    reference: string,
    allowedKinds: ProgramEntryKind[],
    ctx: RefinementContext,
    path: IssuePath
): ProgramEntry | undefined {
    const entry = entries[reference];

    if (!entry) {
        ctx.addIssue({
            code: "custom",
            path,
            message: 'References unknown entry "' + reference + '".'
        });
        return undefined;
    }

    if (!allowedKinds.includes(entry.kind)) {
        ctx.addIssue({
            code: "custom",
            path,
            message: 'Entry "' + reference + '" is a ' + entry.kind + "; expected " + allowedKinds.join(" or ") + "."
        });
        return undefined;
    }

    return entry;
}

function validateBindGroups(
    entries: Record<string, ProgramEntry>,
    command: Extract<ProgramCommand, { kind: "computePass" | "renderPass" }>,
    path: IssuePath,
    ctx: RefinementContext
): void {
    for (const [index, name] of (command.config.bind ?? []).entries()) {
        expectEntry(entries, name, ["bindGroup"], ctx, [...path, "bind", index]);
    }
}

/**
 * Validates only references required by the options runtime.
 * WebGPU validates GPU state compatibility when resources, pipelines, and
 * commands are created or used.
 */
export function validateShaderProgram(
    program: ShaderProgramOptions,
    ctx: RefinementContext
): void {
    const { entries, commandBuffer } = program;

    for (const [name, entry] of Object.entries(entries)) {
        if (entry.kind === "renderPipeline") {
            expectEntry(entries, entry.config.vertex.module, ["shaderModule"], ctx, [name, "vertex", "module"]);

            if (entry.config.fragment) {
                expectEntry(entries, entry.config.fragment.module, ["shaderModule"], ctx, [name, "fragment", "module"]);
            }
        } else if (entry.kind === "computePipeline") {
            expectEntry(entries, entry.config.compute.module, ["shaderModule"], ctx, [name, "compute", "module"]);
        } else if (entry.kind === "bindGroup") {
            for (const [index, reference] of entry.config.bindings.entries()) {
                expectEntry(
                    entries,
                    reference,
                    ["buffer", "texture", "sampler"],
                    ctx,
                    [name, "bindings", index]
                );
            }
        }
    }

    for (const command of commandBuffer.config.commands) {
        const path = [commandBuffer.label, command.label];

        switch (command.kind) {
            case "computePass":
                expectEntry(entries, command.config.pipeline, ["computePipeline"], ctx, [...path, "pipeline"]);
                validateBindGroups(entries, command, path, ctx);
                break;

            case "renderPass":
                expectEntry(entries, command.config.pipeline, ["renderPipeline"], ctx, [...path, "pipeline"]);

                for (const [index, name] of (command.config.buffers ?? []).entries()) {
                    expectEntry(entries, name, ["buffer"], ctx, [...path, "buffers", index]);
                }

                if (command.config.indexBuffer) {
                    expectEntry(
                        entries,
                        command.config.indexBuffer.buffer,
                        ["buffer"],
                        ctx,
                        [...path, "indexBuffer", "buffer"]
                    );
                }

                for (const [index, attachment] of command.config.attachments.entries()) {
                    expectEntry(
                        entries,
                        attachment.view,
                        ["canvas", "texture"],
                        ctx,
                        [...path, "attachments", index, "view"]
                    );
                }

                validateBindGroups(entries, command, path, ctx);
                break;

            case "writeBuffer":
                expectEntry(entries, command.config.dst, ["buffer"], ctx, [...path, "dst"]);
                break;

            case "copyBuffer":
                expectEntry(entries, command.config.src, ["buffer"], ctx, [...path, "src"]);
                expectEntry(entries, command.config.dst, ["buffer"], ctx, [...path, "dst"]);
                break;
        }
    }
}
