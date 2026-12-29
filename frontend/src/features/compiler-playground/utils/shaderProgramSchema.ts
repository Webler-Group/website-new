import { z } from "zod";
import {
    BindGroupSchema,
    BufferSchema,
    CanvasSchema,
    ComputeCommandSchema,
    ComputePipelineSchema,
    CopyBufferCommandSchema,
    RenderCommandSchema,
    RenderPipelineSchema,
    SamplerSchema,
    ShaderModuleSchema,
    TextureSchema,
    WriteBufferCommandSchema
} from "./shaderOptionsSchema";
import { validateShaderProgram } from "./shaderProgramValidation";
import type {
    CommandBufferConfig,
    NamedProgramEntry,
    ProgramCommand,
    ProgramEntry,
    ProgramEntryKind,
    ShaderProgramOptions
} from "./shaderOptionsSchema";

const ProgramEntryDescriptorSchema = z.union([
    BindGroupSchema.transform(config => ({ kind: "bindGroup" as const, config })),
    BufferSchema.transform(config => ({ kind: "buffer" as const, config })),
    ComputePipelineSchema.transform(config => ({ kind: "computePipeline" as const, config })),
    RenderPipelineSchema.transform(config => ({ kind: "renderPipeline" as const, config })),
    SamplerSchema.transform(config => ({ kind: "sampler" as const, config })),
    ShaderModuleSchema.transform(config => ({ kind: "shaderModule" as const, config })),
    TextureSchema.transform(config => ({ kind: "texture" as const, config }))
], {
    error: "Expected a supported resource, shader module, pipeline, or bind-group descriptor."
});

const CanvasDescriptorSchema = CanvasSchema.transform(config => ({
    kind: "canvas" as const,
    config
}));

const CommandDescriptorSchema = z.union([
    ComputeCommandSchema.transform(config => ({ kind: "computePass" as const, config })),
    RenderCommandSchema.transform(config => ({ kind: "renderPass" as const, config })),
    WriteBufferCommandSchema.transform(config => ({ kind: "writeBuffer" as const, config })),
    CopyBufferCommandSchema.transform(config => ({ kind: "copyBuffer" as const, config }))
], {
    error: "Expected a compute pass, render pass, buffer write, or buffer copy command."
});

/*
 * A command buffer is a record of named commands. frame_interval is the only
 * numeric member and is handled separately so command descriptors remain
 * ordinary Zod schemas rather than being parsed by property-name heuristics.
 */
const CommandBufferMemberSchema = z.union([
    z.number().transform(value => ({
        kind: "frameInterval" as const,
        value
    })),
    CommandDescriptorSchema
]);

const CommandBufferSchema = z.record(z.string(), CommandBufferMemberSchema)
    .superRefine((members, ctx) => {
        let commandCount = 0;

        for (const [label, member] of Object.entries(members)) {
            if (label === "frame_interval") {
                if (member.kind !== "frameInterval" || !Number.isInteger(member.value) || member.value < 0) {
                    ctx.addIssue({
                        code: "custom",
                        path: [label],
                        message: 'The reserved "frame_interval" property must be a non-negative integer.'
                    });
                }
                continue;
            }

            if (member.kind === "frameInterval") {
                ctx.addIssue({
                    code: "custom",
                    path: [label],
                    message: 'Only "frame_interval" may contain a number; every other command-buffer property must be a command descriptor.'
                });
                continue;
            }

            commandCount++;
            if (/^(0|[1-9][0-9]*)$/.test(label)) {
                ctx.addIssue({
                    code: "custom",
                    path: [label],
                    message: "Command labels must be descriptive strings, not integer-like keys, so their JSON order remains unambiguous."
                });
            }
        }

        if (commandCount === 0) {
            ctx.addIssue({
                code: "custom",
                message: "A command buffer must contain at least one named command."
            });
        }
    })
    .transform(members => {
        const interval = members.frame_interval;
        const commands = Object.entries(members).flatMap(([label, member]) => {
            if (label === "frame_interval" || member.kind === "frameInterval") return [];

            return [{
                id: label,
                label,
                ...member
            } as ProgramCommand];
        });

        return {
            kind: "commandBuffer" as const,
            config: {
                frame_interval: interval?.kind === "frameInterval" ? interval.value : 1,
                commands
            }
        };
    });

const RootValueSchema = z.union([
    CanvasDescriptorSchema,
    ProgramEntryDescriptorSchema,
    CommandBufferSchema
], {
    error: 'Expected a supported descriptor. The "canvas" key is reserved for the preview surface.'
});

const RootSchema = z.record(z.string(), RootValueSchema);

type ParsedRoot = z.output<typeof RootSchema>;

interface NormalizedRoot {
    entries: Record<string, ProgramEntry>;
    commandBuffers: NamedProgramEntry<"commandBuffer", CommandBufferConfig>[];
}

function namedEntry<K extends ProgramEntryKind, T>(label: string, kind: K, config: T): NamedProgramEntry<K, T> {
    return { id: label, label, kind, config };
}

function normalizeRoot(root: ParsedRoot): NormalizedRoot {
    const entries = Object.create(null) as Record<string, ProgramEntry>;
    const commandBuffers: NamedProgramEntry<"commandBuffer", CommandBufferConfig>[] = [];

    for (const [label, descriptor] of Object.entries(root)) {
        if (descriptor.kind === "commandBuffer") {
            commandBuffers.push(namedEntry(label, "commandBuffer", descriptor.config));
            continue;
        }

        entries[label] = { id: label, label, ...descriptor } as ProgramEntry;
    }

    return { entries, commandBuffers };
}

function addRootIssue(ctx: z.RefinementCtx, path: (string | number)[], message: string): void {
    ctx.addIssue({ code: "custom", path, message });
}

export const ShaderProgramOptionsSchema = RootSchema
    .superRefine((root, ctx) => {
        const { entries, commandBuffers } = normalizeRoot(root);
        const canvasDescriptor = root.canvas;

        if (canvasDescriptor && canvasDescriptor.kind !== "canvas") {
            addRootIssue(
                ctx,
                ["canvas"],
                'The "canvas" key is reserved for the preview surface and must contain a canvas descriptor.'
            );
        }

        for (const [label, entry] of Object.entries(entries)) {
            if (entry.kind === "canvas" && label !== "canvas") {
                addRootIssue(ctx, [label], 'Canvas descriptors must use the reserved "canvas" key.');
            }
        }

        if (commandBuffers.length !== 1) {
            addRootIssue(
                ctx,
                [],
                "Define exactly one command buffer entry; found " + commandBuffers.length + "."
            );
            return;
        }

        const program: ShaderProgramOptions = {
            entries,
            commandBuffer: commandBuffers[0]
        };
        validateShaderProgram(program, ctx);
    })
    .transform(root => {
        const { entries, commandBuffers } = normalizeRoot(root);
        const commandBuffer = commandBuffers[0];
        if (!commandBuffer) return z.NEVER;

        return { entries, commandBuffer };
    });
