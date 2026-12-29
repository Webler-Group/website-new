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
import type {
    CommandBufferConfig,
    NamedProgramEntry,
    ProgramCommand,
    ProgramEntry,
    ProgramEntryKind,
    ShaderProgramOptions
} from "./shaderOptionsSchema";

export * from "./shaderOptionsSchema";
export { createShaderExecutionPlan } from "./shaderExecutionPlan";
export type { ShaderExecutionPlan } from "./shaderExecutionPlan";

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
 * numeric member and is handled separately so the command descriptors remain
 * ordinary Zod schemas rather than being parsed by property-name heuristics.
 */
const CommandBufferMemberSchema = z.union([
    z.number().int().min(0).transform(value => ({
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
                if (member.kind !== "frameInterval") {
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
            if (label === "frame_interval" || member.kind === "frameInterval") {
                return [];
            }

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
type ParsedRootValue = z.output<typeof RootValueSchema>;

interface NormalizedRoot {
    entries: Record<string, ProgramEntry>;
    commandBuffers: NamedProgramEntry<"commandBuffer", CommandBufferConfig>[];
}

function namedEntry<K extends ProgramEntryKind, T>(
    label: string,
    kind: K,
    config: T
): NamedProgramEntry<K, T> {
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

        entries[label] = {
            id: label,
            label,
            ...descriptor
        } as ProgramEntry;
    }

    return { entries, commandBuffers };
}

function addIssue(
    ctx: z.RefinementCtx,
    path: (string | number)[],
    message: string
): void {
    ctx.addIssue({ code: "custom", path, message });
}

function expectEntry(
    entries: Record<string, ProgramEntry>,
    reference: string,
    allowedKinds: ProgramEntryKind[],
    ctx: z.RefinementCtx,
    path: (string | number)[]
): ProgramEntry | undefined {
    const entry = entries[reference];

    if (!entry) {
        addIssue(ctx, path, 'References unknown entry "' + reference + '".');
        return undefined;
    }

    if (!allowedKinds.includes(entry.kind)) {
        addIssue(
            ctx,
            path,
            'Entry "' + reference + '" is a ' + entry.kind + "; expected " + allowedKinds.join(" or ") + "."
        );
        return undefined;
    }

    return entry;
}

function validateCommandBindGroups(
    entries: Record<string, ProgramEntry>,
    commandBuffer: NamedProgramEntry<"commandBuffer", CommandBufferConfig>,
    command: Extract<ProgramCommand, { kind: "computePass" | "renderPass" }>,
    pipeline: string,
    ctx: z.RefinementCtx
): void {
    for (const [index, groupName] of (command.config.bind ?? []).entries()) {
        const group = expectEntry(
            entries,
            groupName,
            ["bindGroup"],
            ctx,
            [commandBuffer.label, command.label, "bind", index]
        );

        if (group?.kind === "bindGroup" && group.config.layout !== pipeline) {
            addIssue(
                ctx,
                [commandBuffer.label, command.label, "bind", index],
                'Bind group "' + groupName + '" uses pipeline layout "' + group.config.layout +
                    '", but this command uses pipeline "' + pipeline + '".'
            );
        }
    }
}

function validateReferences(
    entries: Record<string, ProgramEntry>,
    commandBuffer: NamedProgramEntry<"commandBuffer", CommandBufferConfig>,
    ctx: z.RefinementCtx
): void {
    const pipelineNames = Object.entries(entries)
        .filter(([, entry]) => entry.kind === "renderPipeline" || entry.kind === "computePipeline")
        .map(([name]) => name);

    for (const [label, entry] of Object.entries(entries)) {
        if (entry.kind === "renderPipeline") {
            expectEntry(
                entries,
                entry.config.vertex.module,
                ["shaderModule"],
                ctx,
                [label, "vertex", "module"]
            );

            if (entry.config.fragment) {
                expectEntry(
                    entries,
                    entry.config.fragment.module,
                    ["shaderModule"],
                    ctx,
                    [label, "fragment", "module"]
                );
            }
        } else if (entry.kind === "computePipeline") {
            expectEntry(
                entries,
                entry.config.compute.module,
                ["shaderModule"],
                ctx,
                [label, "compute", "module"]
            );
        } else if (entry.kind === "bindGroup") {
            if (entry.config.layout === undefined) {
                if (pipelineNames.length === 1) {
                    entry.config.layout = pipelineNames[0];
                } else {
                    addIssue(
                        ctx,
                        [label, "layout"],
                        "A bind group must specify layout unless the program contains exactly one pipeline."
                    );
                }
            } else {
                expectEntry(
                    entries,
                    entry.config.layout,
                    ["renderPipeline", "computePipeline"],
                    ctx,
                    [label, "layout"]
                );
            }

            for (const [index, reference] of entry.config.bindings.entries()) {
                const resource = expectEntry(
                    entries,
                    reference,
                    ["buffer", "texture", "sampler"],
                    ctx,
                    [label, "bindings", index]
                );

                if (
                    resource?.kind === "texture" &&
                    resource.config.usage &&
                    !resource.config.usage.includes("TEXTURE_BINDING")
                ) {
                    addIssue(
                        ctx,
                        [label, "bindings", index],
                        'Texture "' + reference + '" needs TEXTURE_BINDING usage for bind group "' + label + '".'
                    );
                }
            }
        }
    }

    for (const command of commandBuffer.config.commands) {
        const path = [commandBuffer.label, command.label];

        if (command.kind === "computePass") {
            expectEntry(entries, command.config.pipeline, ["computePipeline"], ctx, [...path, "pipeline"]);
            validateCommandBindGroups(entries, commandBuffer, command, command.config.pipeline, ctx);
        } else if (command.kind === "renderPass") {
            expectEntry(entries, command.config.pipeline, ["renderPipeline"], ctx, [...path, "pipeline"]);

            for (const [index, buffer] of (command.config.buffers ?? []).entries()) {
                expectEntry(entries, buffer, ["buffer"], ctx, [...path, "buffers", index]);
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

            validateCommandBindGroups(entries, commandBuffer, command, command.config.pipeline, ctx);

            for (const [index, attachment] of command.config.attachments.entries()) {
                expectEntry(
                    entries,
                    attachment.view,
                    ["canvas", "texture"],
                    ctx,
                    [...path, "attachments", index, "view"]
                );
            }
        } else if (command.kind === "writeBuffer") {
            expectEntry(entries, command.config.dst, ["buffer"], ctx, [...path, "dst"]);
        } else if (command.kind === "copyBuffer") {
            expectEntry(entries, command.config.src, ["buffer"], ctx, [...path, "src"]);
            expectEntry(entries, command.config.dst, ["buffer"], ctx, [...path, "dst"]);
        }
    }
}

const ShaderOptionsSchema = RootSchema
    .superRefine((root, ctx) => {
        const { entries, commandBuffers } = normalizeRoot(root);
        const canvasDescriptor = root.canvas;

        if (canvasDescriptor && canvasDescriptor.kind !== "canvas") {
            addIssue(
                ctx,
                ["canvas"],
                'The "canvas" key is reserved for the preview surface and must contain a canvas descriptor.'
            );
        }

        for (const [label, entry] of Object.entries(entries)) {
            if (entry.kind === "canvas" && label !== "canvas") {
                addIssue(ctx, [label], 'Canvas descriptors must use the reserved "canvas" key.');
            }
        }

        if (commandBuffers.length !== 1) {
            addIssue(
                ctx,
                [],
                "Define exactly one command buffer entry; found " + commandBuffers.length + "."
            );
            return;
        }

        validateReferences(entries, commandBuffers[0], ctx);
    })
    .transform(root => {
        const { entries, commandBuffers } = normalizeRoot(root);
        const commandBuffer = commandBuffers[0];

        // The superRefine above guarantees exactly one command buffer.
        if (!commandBuffer) {
            return z.NEVER;
        }

        return { entries, commandBuffer };
    });

/**
 * Parses the label-keyed WebGPU options document.
 *
 * Zod handles descriptor classification and structural validation. The root
 * refinement handles references between descriptors; runtime capability and
 * compatibility checks remain in createShaderExecutionPlan.
 */
export function parseShaderOptions(source: string): ShaderProgramOptions {
    let parsed: unknown;

    try {
        parsed = JSON.parse(source);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error("Invalid JSON in shader options: " + message);
    }

    const result = ShaderOptionsSchema.safeParse(parsed);
    if (!result.success) {
        throw new Error("Invalid shader options:\n" + z.prettifyError(result.error));
    }

    return result.data;
}
