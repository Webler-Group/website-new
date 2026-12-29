import {
    RESOLUTION_SCALES,
    TEXTURE_FORMATS
} from "./shaderOptionsSchema";
import type {
    CanvasConfig,
    ProgramCommand,
    ProgramEntry,
    ShaderProgramOptions
} from "./shaderOptionsSchema";

export interface ShaderExecutionPlan {
    frameInterval: number;
    resolutionScale: (typeof RESOLUTION_SCALES)[number];
    canvasSize: string;
    canvasFormat: "$preferred" | (typeof TEXTURE_FORMATS)[number];
    canvasLabel: string;
    entries: Record<string, ProgramEntry>;
    commands: ProgramCommand[];
}

/**
 * Validates cross-entry relationships and derives display/runtime defaults.
 * The normalized entries and ordered commands are retained for the browser executor.
 */
export function createShaderExecutionPlan(program: ShaderProgramOptions): ShaderExecutionPlan {
    const { entries, commandBuffer } = program;
    const commands = commandBuffer.config.commands;

    for (const [name, entry] of Object.entries(entries)) {
        if (entry.kind === "texture" && entry.config.source?.type === "url" &&
            entry.config.usage && !entry.config.usage.includes("COPY_DST")) {
            throw new Error('Image-backed texture "' + name + '" needs COPY_DST usage.');
        }
    }
    const canvasEntries = Object.values(entries).filter(
        (entry): entry is Extract<ProgramEntry, { kind: "canvas" }> => entry.kind === "canvas"
    );

    if (canvasEntries.length > 1) {
        throw new Error("The preview supports exactly one canvas surface.");
    }

    const canvasEntry = canvasEntries[0];
    const canvas: CanvasConfig = canvasEntry?.config ?? {};

    if (canvas.dimension !== undefined && canvas.dimension !== "2d") {
        throw new Error("The preview canvas must be a 2D surface.");
    }
    if ((canvas.mipLevelCount ?? 1) !== 1 || (canvas.sampleCount ?? 1) !== 1) {
        throw new Error("The presentation canvas must use one mip level and one sample.");
    }

    let canvasFormat = canvas.format ?? "$preferred";
    // If a fragment target explicitly chooses a format for the canvas, use that
    // format unless the canvas descriptor has already chosen a different one.
    const explicitCanvasFormats = new Set<string>();
    for (const command of commands) {
        if (command.kind !== "renderPass") continue;
        const pipelineEntry = entries[command.config.pipeline];
        if (!pipelineEntry || pipelineEntry.kind !== "renderPipeline" || !pipelineEntry.config.fragment?.targets) continue;
        command.config.attachments.forEach((attachment, index) => {
            if (entries[attachment.view]?.kind !== "canvas") return;
            const targetFormat = pipelineEntry.config.fragment!.targets![index]?.format;
            if (targetFormat && targetFormat !== "$presentation") explicitCanvasFormats.add(targetFormat);
        });
    }
    if (explicitCanvasFormats.size > 1) {
        throw new Error("The preview canvas cannot be configured to multiple fragment-target formats.");
    }
    if (explicitCanvasFormats.size === 1) {
        const explicitFormat = [...explicitCanvasFormats][0] as (typeof TEXTURE_FORMATS)[number];
        if (canvas.format && canvas.format !== "$preferred" && canvas.format !== explicitFormat) {
            throw new Error("The pipeline target format must match the canvas format.");
        }
        if (!canvas.format || canvas.format === "$preferred") canvasFormat = explicitFormat;
    }

    const bindGroupUses = new Map<string, { pipeline: string; index: number }>();
    const pipelineTargetFormats = new Map<string, string>();

    const getTextureFormat = (name: string): string => {
        const entry = entries[name];
        if (!entry) throw new Error('Unknown attachment "' + name + '".');
        if (entry.kind === "canvas") return canvasFormat;
        if (entry.kind === "texture") return entry.config.format ?? "rgba8unorm";
        throw new Error('Attachment "' + name + '" must be a canvas or texture.');
    };

    for (const command of commands) {
        if (command.kind === "computePass" || command.kind === "renderPass") {
            for (const [index, bindGroupName] of (command.config.bind ?? []).entries()) {
                const bindGroupEntry = entries[bindGroupName];
                if (!bindGroupEntry || bindGroupEntry.kind !== "bindGroup") {
                    throw new Error('Command "' + command.label + '" references an invalid bind group "' + bindGroupName + '".');
                }
                if (bindGroupEntry.config.layout !== command.config.pipeline) {
                    throw new Error(
                        'Bind group "' + bindGroupName + '" uses layout "' + bindGroupEntry.config.layout +
                        '", but command "' + command.label + '" uses pipeline "' + command.config.pipeline + '".'
                    );
                }
                const previousUse = bindGroupUses.get(bindGroupName);
                if (previousUse && (previousUse.pipeline !== command.config.pipeline || previousUse.index !== index)) {
                    throw new Error('Bind group "' + bindGroupName + '" is used at incompatible pipeline/group positions.');
                }
                bindGroupUses.set(bindGroupName, { pipeline: command.config.pipeline, index });
            }
        }

        if (command.kind === "writeBuffer") {
            const target = entries[command.config.dst];
            if (!target || target.kind !== "buffer") {
                throw new Error('Command "' + command.label + '" must write to a buffer.');
            }
            const offset = command.config.offset ?? 0;
            if (offset % 4 !== 0) {
                throw new Error('Command "' + command.label + '" has a write offset that is not 4-byte aligned.');
            }
            if (command.config.data === "$uniforms") {
                if (offset + 64 > target.config.size || (target.config.usage && !target.config.usage.includes("COPY_DST"))) {
                    throw new Error(
                        'The "$uniforms" destination "' + command.config.dst +
                        '" must be at least 64 bytes and allow COPY_DST.'
                    );
                }
            } else if (Array.isArray(command.config.data)) {
                if (offset + command.config.data.length * 4 > target.config.size) {
                    throw new Error('Command "' + command.label + '" writes beyond buffer "' + command.config.dst + '".');
                }
                if (target.config.usage && !target.config.usage.includes("COPY_DST")) {
                    throw new Error('Buffer "' + command.config.dst + '" needs COPY_DST usage.');
                }
            } else {
                throw new Error(
                    'Runtime value "' + command.config.data +
                    '" is not defined. Only "$uniforms" is currently available as a runtime write source.'
                );
            }
        }

        if (command.kind === "copyBuffer") {
            const source = entries[command.config.src];
            const destination = entries[command.config.dst];
            if (!source || source.kind !== "buffer" || !destination || destination.kind !== "buffer") {
                throw new Error('Command "' + command.label + '" must copy between buffers.');
            }
            const sourceOffset = command.config.srcOffset ?? 0;
            const destinationOffset = command.config.dstOffset ?? 0;
            const size = command.config.size ??
                Math.min(source.config.size - sourceOffset, destination.config.size - destinationOffset);
            if (
                size <= 0 || sourceOffset % 4 !== 0 || destinationOffset % 4 !== 0 || size % 4 !== 0 ||
                sourceOffset + size > source.config.size || destinationOffset + size > destination.config.size
            ) {
                throw new Error('Command "' + command.label + '" has an invalid or unaligned buffer-copy range.');
            }
            if (
                (source.config.usage && !source.config.usage.includes("COPY_SRC")) ||
                (destination.config.usage && !destination.config.usage.includes("COPY_DST"))
            ) {
                throw new Error('Command "' + command.label + '" requires COPY_SRC on its source and COPY_DST on its destination.');
            }
        }

        if (command.kind === "computePass") {
            for (const dimension of command.config.workgroups) {
                if (typeof dimension === "string") {
                    throw new Error(
                        'Runtime value "' + dimension +
                        '" is not defined. Numeric input controls have not been added yet.'
                    );
                }
            }
        }

        if (command.kind === "renderPass") {
            const pipelineEntry = entries[command.config.pipeline];
            if (!pipelineEntry || pipelineEntry.kind !== "renderPipeline") {
                throw new Error('"' + command.config.pipeline + '" is not a render pipeline.');
            }

            const pipeline = pipelineEntry.config;
            if (pipeline.depthStencil) {
                throw new Error("Depth/stencil pipeline state is not supported by the current attachment schema.");
            }
            if ((pipeline.multisample?.count ?? 1) !== 1) {
                throw new Error("Multisampled render pipelines are not supported by the current preview executor.");
            }

            const vertexLayouts = pipeline.vertex.buffers ?? [];
            const vertexBuffers = command.config.buffers ?? [];
            if (vertexLayouts.length !== vertexBuffers.length) {
                throw new Error(
                    'Render command "' + command.label + '" supplies ' + vertexBuffers.length +
                    " vertex buffers, but pipeline '" + command.config.pipeline + "' declares " +
                    vertexLayouts.length + " vertex-buffer layouts."
                );
            }

            const draw = command.config.draw;
            if (typeof draw !== "number" && "indexCount" in draw) {
                if (!command.config.indexBuffer) {
                    throw new Error('Indexed draw "' + command.label + '" requires an indexBuffer descriptor.');
                }
                const alignment = command.config.indexBuffer.format === "uint16" ? 2 : 4;
                const indexEntry = entries[command.config.indexBuffer.buffer];
                const indexOffset = command.config.indexBuffer.offset ?? 0;
                if (indexOffset % alignment !== 0) {
                    throw new Error('Indexed draw "' + command.label + '" has a misaligned index-buffer offset.');
                }
                if (indexEntry?.kind === "buffer") {
                    const indexSize = command.config.indexBuffer.size;
                    if (indexOffset > indexEntry.config.size ||
                        (indexSize !== undefined && (
                            indexSize % alignment !== 0 ||
                            indexOffset + indexSize > indexEntry.config.size
                        ))) {
                        throw new Error('Indexed draw "' + command.label + '" has an invalid index-buffer range.');
                    }
                    const indexElementBytes = alignment;
                    const byteRange = indexSize ?? (indexEntry.config.size - indexOffset);
                    const firstIndex = draw.firstIndex ?? 0;
                    if ((firstIndex + draw.indexCount) * indexElementBytes > byteRange) {
                        throw new Error('Indexed draw "' + command.label + '" reads beyond its index-buffer range.');
                    }
                    if (indexEntry.config.usage && !indexEntry.config.usage.includes("INDEX")) {
                        throw new Error('Index buffer "' + command.config.indexBuffer.buffer + '" needs INDEX usage.');
                    }
                }
            } else if (command.config.indexBuffer) {
                throw new Error('Render command "' + command.label + '" declares an index buffer but uses a non-indexed draw.');
            }

            const colorAttachments = command.config.attachments;
            if (!pipeline.fragment && colorAttachments.length > 0) {
                throw new Error('Render pipeline "' + command.config.pipeline + '" needs a fragment stage.');
            }
            if (pipeline.fragment?.targets && pipeline.fragment.targets.length !== colorAttachments.length) {
                throw new Error(
                    'Render pipeline "' + command.config.pipeline + '" declares ' + pipeline.fragment.targets.length +
                    " fragment targets, but command '" + command.label + "' has " + colorAttachments.length + " attachments."
                );
            }

            const targetFormats = pipeline.fragment?.targets
                ? pipeline.fragment.targets.map(target => target.format)
                : colorAttachments.map(attachment =>
                    entries[attachment.view]?.kind === "canvas" ? "$presentation" : getTextureFormat(attachment.view)
                );
            const previousFormats = pipelineTargetFormats.get(command.config.pipeline);
            if (previousFormats && previousFormats !== JSON.stringify(targetFormats)) {
                throw new Error('Render commands using pipeline "' + command.config.pipeline + '" must use matching attachment formats.');
            }
            pipelineTargetFormats.set(command.config.pipeline, JSON.stringify(targetFormats));

            for (const [index, attachment] of colorAttachments.entries()) {
                const target = entries[attachment.view];
                if (!target || (target.kind !== "canvas" && target.kind !== "texture")) {
                    throw new Error('Attachment "' + attachment.view + '" must reference a canvas or texture.');
                }
                if (target.kind === "canvas" && canvas.usage && !canvas.usage.includes("RENDER_ATTACHMENT")) {
                    throw new Error('Canvas "' + attachment.view + '" needs RENDER_ATTACHMENT usage.');
                }
                if (target.kind === "texture") {
                    if ((target.config.sampleCount ?? 1) !== 1) {
                        throw new Error('Texture attachment "' + attachment.view + '" must have sampleCount 1.');
                    }
                    if (target.config.usage && !target.config.usage.includes("RENDER_ATTACHMENT")) {
                        throw new Error('Texture "' + attachment.view + '" needs RENDER_ATTACHMENT usage.');
                    }
                }

                const expectedFormat = targetFormats[index] === "$presentation"
                    ? canvasFormat
                    : targetFormats[index];
                const actualFormat = getTextureFormat(attachment.view);
                if (expectedFormat !== actualFormat) {
                    throw new Error(
                        'Attachment "' + attachment.view + '" has format "' + actualFormat +
                        '", but pipeline "' + command.config.pipeline + '" expects "' + expectedFormat + '".'
                    );
                }
            }

            for (const bufferName of vertexBuffers) {
                const buffer = entries[bufferName];
                if (buffer?.kind === "buffer" && buffer.config.usage && !buffer.config.usage.includes("VERTEX")) {
                    throw new Error('Vertex buffer "' + bufferName + '" needs VERTEX usage.');
                }
            }
        }
    }

    for (const entry of Object.values(entries)) {
        if (entry.kind === "shaderModule" && entry.config.code.startsWith("$") && entry.config.code !== "$editor0") {
            throw new Error(
                'Shader module "' + entry.label + '" references an unavailable editor source "' +
                entry.config.code + '". Only "$editor0" is currently available.'
            );
        }
    }

    return {
        frameInterval: commandBuffer.config.frame_interval,
        resolutionScale: canvas.resolution_scale ?? 1,
        canvasSize: canvas.size ?? "100%",
        canvasFormat,
        canvasLabel: canvasEntry?.label ?? "canvas",
        entries,
        commands
    };
}
