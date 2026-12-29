import { z } from "zod";
import type {
    CommandBufferConfig,
    NamedProgramEntry,
    ProgramCommand,
    ProgramEntry,
    ProgramEntryKind,
    ShaderProgramOptions
} from "./shaderOptionsSchema";

type IssuePath = (string | number)[];
type RefinementContext = z.RefinementCtx;

function addIssue(ctx: RefinementContext, path: IssuePath, message: string): void {
    ctx.addIssue({ code: "custom", path, message });
}

function expectEntry(
    entries: Record<string, ProgramEntry>,
    reference: string,
    allowedKinds: ProgramEntryKind[],
    ctx: RefinementContext,
    path: IssuePath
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

function hasUsage(usage: string[] | undefined, required: string): boolean {
    return usage === undefined || usage.includes(required);
}

function resolveCanvasFormat(
    entries: Record<string, ProgramEntry>,
    commands: ProgramCommand[],
    ctx: RefinementContext
): string {
    const canvasEntry = entries.canvas;
    const configuredFormat = canvasEntry?.kind === "canvas"
        ? canvasEntry.config.format ?? "$preferred"
        : "$preferred";
    const inferredFormats = new Set<string>();

    for (const command of commands) {
        if (command.kind !== "renderPass") continue;

        const pipelineEntry = entries[command.config.pipeline];
        if (pipelineEntry?.kind !== "renderPipeline" || !pipelineEntry.config.fragment?.targets) continue;

        command.config.attachments.forEach((attachment, index) => {
            if (entries[attachment.view]?.kind !== "canvas") return;
            const targetFormat = pipelineEntry.config.fragment?.targets?.[index]?.format;
            if (targetFormat && targetFormat !== "$presentation") inferredFormats.add(targetFormat);
        });
    }

    if (inferredFormats.size > 1) {
        addIssue(ctx, ["canvas", "format"], "The preview canvas cannot use multiple fragment-target formats.");
    }

    const inferredFormat = inferredFormats.values().next().value;
    if (inferredFormat !== undefined) {
        if (configuredFormat !== "$preferred" && configuredFormat !== inferredFormat) {
            addIssue(
                ctx,
                ["canvas", "format"],
                'The canvas format "' + configuredFormat + '" does not match the render-pipeline target format "' +
                    inferredFormat + '".'
            );
        }
        return inferredFormat;
    }

    return configuredFormat;
}

function getAttachmentFormat(entry: ProgramEntry | undefined, canvasFormat: string): string | undefined {
    if (entry?.kind === "canvas") return canvasFormat;
    if (entry?.kind === "texture") return entry.config.format ?? "rgba8unorm";
    return undefined;
}

function validateBindGroupUses(
    entries: Record<string, ProgramEntry>,
    commandBuffer: NamedProgramEntry<"commandBuffer", CommandBufferConfig>,
    command: Extract<ProgramCommand, { kind: "computePass" | "renderPass" }>,
    bindGroupUses: Map<string, { pipeline: string; index: number }>,
    ctx: RefinementContext
): void {
    const pipeline = command.config.pipeline;

    for (const [index, groupName] of (command.config.bind ?? []).entries()) {
        const path = [commandBuffer.label, command.label, "bind", index];
        const group = expectEntry(entries, groupName, ["bindGroup"], ctx, path);
        if (group?.kind !== "bindGroup") continue;

        if (group.config.layout !== undefined && group.config.layout !== pipeline) {
            addIssue(
                ctx,
                path,
                'Bind group "' + groupName + '" declares pipeline layout "' + group.config.layout +
                    '", but this command uses pipeline "' + pipeline + '".'
            );
        }

        const previousUse = bindGroupUses.get(groupName);
        if (previousUse && (previousUse.pipeline !== pipeline || previousUse.index !== index)) {
            addIssue(
                ctx,
                path,
                'Bind group "' + groupName + '" must use the same pipeline and group index in every command.'
            );
        } else {
            bindGroupUses.set(groupName, { pipeline, index });
        }
    }
}

function validateBufferWrite(
    entries: Record<string, ProgramEntry>,
    commandBuffer: NamedProgramEntry<"commandBuffer", CommandBufferConfig>,
    command: Extract<ProgramCommand, { kind: "writeBuffer" }>,
    ctx: RefinementContext
): void {
    const path = [commandBuffer.label, command.label];
    const destination = expectEntry(entries, command.config.dst, ["buffer"], ctx, [...path, "dst"]);
    if (destination?.kind !== "buffer") return;

    const offset = command.config.offset ?? 0;
    if (offset % 4 !== 0) {
        addIssue(ctx, [...path, "offset"], "Buffer-write offsets must be 4-byte aligned.");
    }

    if (command.config.data === "$uniforms") {
        if (offset + 64 > destination.config.size) {
            addIssue(
                ctx,
                [...path, "dst"],
                'The "$uniforms" destination "' + command.config.dst + '" must have at least 64 writable bytes.'
            );
        }
        if (!hasUsage(destination.config.usage, "COPY_DST")) {
            addIssue(ctx, [...path, "dst"], 'Buffer "' + command.config.dst + '" needs COPY_DST usage.');
        }
    } else if (Array.isArray(command.config.data)) {
        if (offset + command.config.data.length * 4 > destination.config.size) {
            addIssue(ctx, [...path, "data"], 'The write exceeds the declared size of buffer "' + command.config.dst + '".');
        }
        if (!hasUsage(destination.config.usage, "COPY_DST")) {
            addIssue(ctx, [...path, "dst"], 'Buffer "' + command.config.dst + '" needs COPY_DST usage.');
        }
    }
}

function validateBufferCopy(
    entries: Record<string, ProgramEntry>,
    commandBuffer: NamedProgramEntry<"commandBuffer", CommandBufferConfig>,
    command: Extract<ProgramCommand, { kind: "copyBuffer" }>,
    ctx: RefinementContext
): void {
    const path = [commandBuffer.label, command.label];
    const source = expectEntry(entries, command.config.src, ["buffer"], ctx, [...path, "src"]);
    const destination = expectEntry(entries, command.config.dst, ["buffer"], ctx, [...path, "dst"]);
    if (source?.kind !== "buffer" || destination?.kind !== "buffer") return;

    const sourceOffset = command.config.srcOffset ?? 0;
    const destinationOffset = command.config.dstOffset ?? 0;
    const size = command.config.size ??
        Math.min(source.config.size - sourceOffset, destination.config.size - destinationOffset);

    if (
        size <= 0 ||
        sourceOffset % 4 !== 0 ||
        destinationOffset % 4 !== 0 ||
        size % 4 !== 0 ||
        sourceOffset + size > source.config.size ||
        destinationOffset + size > destination.config.size
    ) {
        addIssue(
            ctx,
            path,
            "The buffer-copy range must be positive, 4-byte aligned, and within both declared buffers."
        );
    }

    if (!hasUsage(source.config.usage, "COPY_SRC")) {
        addIssue(ctx, [...path, "src"], 'Buffer "' + command.config.src + '" needs COPY_SRC usage.');
    }
    if (!hasUsage(destination.config.usage, "COPY_DST")) {
        addIssue(ctx, [...path, "dst"], 'Buffer "' + command.config.dst + '" needs COPY_DST usage.');
    }
}

function validateRenderCommand(
    entries: Record<string, ProgramEntry>,
    commandBuffer: NamedProgramEntry<"commandBuffer", CommandBufferConfig>,
    command: Extract<ProgramCommand, { kind: "renderPass" }>,
    canvasFormat: string,
    pipelineFormats: Map<string, string>,
    bindGroupUses: Map<string, { pipeline: string; index: number }>,
    ctx: RefinementContext
): void {
    const path = [commandBuffer.label, command.label];
    const pipelineEntry = expectEntry(
        entries,
        command.config.pipeline,
        ["renderPipeline"],
        ctx,
        [...path, "pipeline"]
    );
    const pipeline = pipelineEntry?.kind === "renderPipeline" ? pipelineEntry.config : undefined;

    validateBindGroupUses(entries, commandBuffer, command, bindGroupUses, ctx);

    const vertexBuffers = command.config.buffers ?? [];
    if (pipeline) {
        const vertexLayouts = pipeline.vertex.buffers ?? [];
        if (vertexLayouts.length !== vertexBuffers.length) {
            addIssue(
                ctx,
                [...path, "buffers"],
                'This command supplies ' + vertexBuffers.length + " vertex buffers, but pipeline '" +
                    command.config.pipeline + "' declares " + vertexLayouts.length + " vertex-buffer layouts."
            );
        }
    }

    for (const [index, name] of vertexBuffers.entries()) {
        const buffer = expectEntry(entries, name, ["buffer"], ctx, [...path, "buffers", index]);
        if (buffer?.kind === "buffer" && !hasUsage(buffer.config.usage, "VERTEX")) {
            addIssue(ctx, [...path, "buffers", index], 'Buffer "' + name + '" needs VERTEX usage.');
        }
    }

    const draw = command.config.draw;
    const indexedDraw = typeof draw !== "number" && "indexCount" in draw;
    if (indexedDraw && !command.config.indexBuffer) {
        addIssue(ctx, [...path, "indexBuffer"], "An indexed draw requires an indexBuffer descriptor.");
    } else if (!indexedDraw && command.config.indexBuffer) {
        addIssue(ctx, [...path, "indexBuffer"], "An indexBuffer can only be used with an indexed draw.");
    }

    if (command.config.indexBuffer) {
        const indexConfig = command.config.indexBuffer;
        const indexBuffer = expectEntry(
            entries,
            indexConfig.buffer,
            ["buffer"],
            ctx,
            [...path, "indexBuffer", "buffer"]
        );

        if (indexBuffer?.kind === "buffer") {
            const alignment = indexConfig.format === "uint16" ? 2 : 4;
            const offset = indexConfig.offset ?? 0;
            const byteRange = indexConfig.size ?? (indexBuffer.config.size - offset);

            if (
                offset % alignment !== 0 ||
                offset > indexBuffer.config.size ||
                (indexConfig.size !== undefined && (
                    indexConfig.size % alignment !== 0 ||
                    offset + indexConfig.size > indexBuffer.config.size
                ))
            ) {
                addIssue(ctx, [...path, "indexBuffer"], "The index-buffer byte range is invalid or misaligned.");
            }

            if (indexedDraw && typeof draw !== "number" && "indexCount" in draw) {
                const firstIndex = draw.firstIndex ?? 0;
                if ((firstIndex + draw.indexCount) * alignment > byteRange) {
                    addIssue(ctx, [...path, "draw"], "The indexed draw reads beyond the declared index-buffer range.");
                }
            }

            if (!hasUsage(indexBuffer.config.usage, "INDEX")) {
                addIssue(ctx, [...path, "indexBuffer", "buffer"], 'Index buffer "' + indexConfig.buffer + '" needs INDEX usage.');
            }
        }
    }

    const targetEntries = command.config.attachments.map((attachment, index) =>
        expectEntry(entries, attachment.view, ["canvas", "texture"], ctx, [...path, "attachments", index, "view"])
    );

    if (pipeline && !pipeline.fragment) {
        addIssue(
            ctx,
            [...path, "pipeline"],
            'Render pipeline "' + command.config.pipeline + '" needs a fragment stage for color attachments.'
        );
    }

    if (pipeline?.fragment?.targets && pipeline.fragment.targets.length !== command.config.attachments.length) {
        addIssue(
            ctx,
            [...path, "attachments"],
            'Pipeline "' + command.config.pipeline + '" declares ' + pipeline.fragment.targets.length +
                " fragment targets, but this command has " + command.config.attachments.length + " attachments."
        );
    }

    const targetFormats = pipeline?.fragment?.targets
        ? pipeline.fragment.targets.map(target => target.format)
        : targetEntries.map(entry => entry?.kind === "canvas"
            ? "$presentation"
            : entry?.kind === "texture"
                ? entry.config.format ?? "rgba8unorm"
                : undefined);

    if (pipeline) {
        const serializedFormats = JSON.stringify(targetFormats);
        const previousFormats = pipelineFormats.get(command.config.pipeline);
        if (previousFormats !== undefined && previousFormats !== serializedFormats) {
            addIssue(
                ctx,
                [...path, "attachments"],
                'Render commands using pipeline "' + command.config.pipeline + '" must use the same attachment formats.'
            );
        } else {
            pipelineFormats.set(command.config.pipeline, serializedFormats);
        }
    }

    command.config.attachments.forEach((attachment, index) => {
        const target = targetEntries[index];

        if (target?.kind === "canvas") {
            if (!hasUsage(target.config.usage, "RENDER_ATTACHMENT")) {
                addIssue(ctx, [...path, "attachments", index, "view"], 'Canvas "' + attachment.view + '" needs RENDER_ATTACHMENT usage.');
            }
        } else if (target?.kind === "texture") {
            if ((target.config.sampleCount ?? 1) !== 1) {
                addIssue(ctx, [...path, "attachments", index, "view"], 'Texture attachment "' + attachment.view + '" must have sampleCount 1.');
            }
            if (target.config.dimension !== undefined && target.config.dimension !== "2d") {
                addIssue(ctx, [...path, "attachments", index, "view"], 'Texture attachment "' + attachment.view + '" must be 2D.');
            }
            if (!hasUsage(target.config.usage, "RENDER_ATTACHMENT")) {
                addIssue(ctx, [...path, "attachments", index, "view"], 'Texture "' + attachment.view + '" needs RENDER_ATTACHMENT usage.');
            }
        }

        const expectedFormat = targetFormats[index];
        const actualFormat = getAttachmentFormat(target, canvasFormat);
        if (expectedFormat !== undefined && actualFormat !== undefined) {
            const resolvedExpected = expectedFormat === "$presentation" ? canvasFormat : expectedFormat;
            // "$preferred" cannot be resolved until the browser's GPU adapter is available.
            if (resolvedExpected !== "$preferred" && resolvedExpected !== actualFormat) {
                addIssue(
                    ctx,
                    [...path, "attachments", index],
                    'Attachment "' + attachment.view + '" has format "' + actualFormat +
                        '", but pipeline "' + command.config.pipeline + '" expects "' + resolvedExpected + '".'
                );
            }
        }
    });
}

function validateProgramEntries(entries: Record<string, ProgramEntry>, ctx: RefinementContext): void {
    for (const [name, entry] of Object.entries(entries)) {
        if (entry.kind === "buffer" && entry.config.source?.type === "data") {
            if (entry.config.source.data.length * 4 > entry.config.size) {
                addIssue(ctx, [name, "source", "data"], 'Initial data exceeds the declared size of buffer "' + name + '".');
            }
        }

        if (entry.kind === "texture" && entry.config.source?.type === "url" &&
            !hasUsage(entry.config.usage, "COPY_DST")) {
            addIssue(ctx, [name, "usage"], 'Image-backed texture "' + name + '" needs COPY_DST usage.');
        }

        if (entry.kind === "canvas") {
            if (entry.config.dimension !== undefined && entry.config.dimension !== "2d") {
                addIssue(ctx, [name, "dimension"], "The preview canvas must be a 2D surface.");
            }
            if ((entry.config.mipLevelCount ?? 1) !== 1 || (entry.config.sampleCount ?? 1) !== 1) {
                addIssue(ctx, [name], "The preview canvas must use one mip level and one sample.");
            }
        }

        if (entry.kind === "renderPipeline") {
            expectEntry(entries, entry.config.vertex.module, ["shaderModule"], ctx, [name, "vertex", "module"]);
            if (entry.config.fragment) {
                expectEntry(entries, entry.config.fragment.module, ["shaderModule"], ctx, [name, "fragment", "module"]);
            }
        } else if (entry.kind === "computePipeline") {
            expectEntry(entries, entry.config.compute.module, ["shaderModule"], ctx, [name, "compute", "module"]);
        } else if (entry.kind === "bindGroup") {
            if (entry.config.layout !== undefined) {
                expectEntry(entries, entry.config.layout, ["renderPipeline", "computePipeline"], ctx, [name, "layout"]);
            }

            for (const [index, reference] of entry.config.bindings.entries()) {
                const resource = expectEntry(
                    entries,
                    reference,
                    ["buffer", "texture", "sampler"],
                    ctx,
                    [name, "bindings", index]
                );

                if (resource?.kind === "texture" && !hasUsage(resource.config.usage, "TEXTURE_BINDING")) {
                    addIssue(
                        ctx,
                        [name, "bindings", index],
                        'Texture "' + reference + '" needs TEXTURE_BINDING usage for bind group "' + name + '".'
                    );
                }
            }
        }
    }
}

export function validateShaderProgram(program: ShaderProgramOptions, ctx: RefinementContext): void {
    const { entries, commandBuffer } = program;
    const commands = commandBuffer.config.commands;
    const canvasFormat = resolveCanvasFormat(entries, commands, ctx);
    const pipelineFormats = new Map<string, string>();
    const bindGroupUses = new Map<string, { pipeline: string; index: number }>();

    validateProgramEntries(entries, ctx);

    for (const command of commands) {
        if (command.kind === "computePass") {
            const path = [commandBuffer.label, command.label];
            expectEntry(entries, command.config.pipeline, ["computePipeline"], ctx, [...path, "pipeline"]);
            validateBindGroupUses(entries, commandBuffer, command, bindGroupUses, ctx);
        } else if (command.kind === "renderPass") {
            validateRenderCommand(
                entries,
                commandBuffer,
                command,
                canvasFormat,
                pipelineFormats,
                bindGroupUses,
                ctx
            );
        } else if (command.kind === "writeBuffer") {
            validateBufferWrite(entries, commandBuffer, command, ctx);
        } else if (command.kind === "copyBuffer") {
            validateBufferCopy(entries, commandBuffer, command, ctx);
        }
    }
}
