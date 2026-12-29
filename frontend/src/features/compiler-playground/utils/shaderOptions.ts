import { z } from "zod";

/**
 * The public options document deliberately uses labels as object keys.
 * The parser adds id/kind/label metadata in memory; these derived fields are
 * never serialized back into the user's JSON.
 */

const RESOLUTION_SCALES = [2, 1, 0.5, 0.25, 0.125] as const;

const BUFFER_USAGES = [
    "MAP_READ", "MAP_WRITE", "COPY_SRC", "COPY_DST", "INDEX",
    "VERTEX", "UNIFORM", "STORAGE", "INDIRECT", "QUERY_RESOLVE"
] as const;

const TEXTURE_USAGES = [
    "COPY_SRC", "COPY_DST", "TEXTURE_BINDING",
    "STORAGE_BINDING", "RENDER_ATTACHMENT"
] as const;

const TEXTURE_FORMATS = [
    "r8unorm", "r8snorm", "r8uint", "r8sint",
    "r16uint", "r16sint", "r16float",
    "rg8unorm", "rg8snorm", "rg8uint", "rg8sint",
    "r32uint", "r32sint", "r32float",
    "rg16uint", "rg16sint", "rg16float",
    "rgba8unorm", "rgba8unorm-srgb", "rgba8snorm",
    "rgba8uint", "rgba8sint", "bgra8unorm", "bgra8unorm-srgb",
    "rgb10a2unorm", "rg32uint", "rg32sint", "rg32float",
    "rgba16uint", "rgba16sint", "rgba16float",
    "rgba32uint", "rgba32sint", "rgba32float"
] as const;

const TOPOLOGIES = [
    "point-list", "line-list", "line-strip", "triangle-list", "triangle-strip"
] as const;

const RuntimeReferenceSchema = z.string().regex(
    /^\$[A-Za-z_][A-Za-z0-9_.]*(?:\[\d+\])?$/,
    "Runtime references must start with '$' and contain a valid identifier."
);

const PositiveIntegerSchema = z.number().int().positive();
const NonNegativeIntegerSchema = z.number().int().min(0);
const TextureFormatSchema = z.enum(TEXTURE_FORMATS);
const BufferUsageSchema = z.enum(BUFFER_USAGES);
const TextureUsageSchema = z.enum(TEXTURE_USAGES);

const BufferSourceSchema = z.union([
    z.strictObject({ type: z.literal("url"), url: z.url() }),
    z.strictObject({ type: z.literal("data"), data: z.array(z.number().finite()) })
]);

const BufferSchema = z.strictObject({
    size: PositiveIntegerSchema.multipleOf(4),
    usage: z.array(BufferUsageSchema).optional(),
    mappedAtCreation: z.boolean().optional(),
    source: BufferSourceSchema.optional()
});

const TextureSourceSchema = z.union([
    z.strictObject({ type: z.literal("url"), url: z.url() })
]);

const TextureSizeSchema = z.union([
    z.literal("output"),
    z.tuple([PositiveIntegerSchema, PositiveIntegerSchema]),
    z.strictObject({
        width: PositiveIntegerSchema,
        height: PositiveIntegerSchema,
        depthOrArrayLayers: PositiveIntegerSchema.optional()
    })
]);

const TextureSchema = z.strictObject({
    size: TextureSizeSchema.optional(),
    format: TextureFormatSchema.optional(),
    usage: z.array(TextureUsageSchema).optional(),
    dimension: z.enum(["1d", "2d", "3d"]).optional(),
    mipLevelCount: PositiveIntegerSchema.optional(),
    sampleCount: z.union([z.literal(1), z.literal(4)]).optional(),
    source: TextureSourceSchema.optional()
});

const CanvasSizeSchema = z.string().regex(
    /^\d+(?:\.\d+)?(?:px|%|vw|vh|vmin|vmax)$/,
    "Canvas size must be a CSS length such as '100%', '100vmin', or '640px'."
);

const CanvasSchema = z.strictObject({
    size: CanvasSizeSchema.optional(),
    resolution_scale: z.union([z.literal(2), z.literal(1), z.literal(0.5), z.literal(0.25), z.literal(0.125)]).optional(),
    format: z.union([z.literal("$preferred"), TextureFormatSchema]).optional(),
    usage: z.array(TextureUsageSchema).optional(),
    dimension: z.enum(["1d", "2d", "3d"]).optional(),
    mipLevelCount: PositiveIntegerSchema.optional(),
    sampleCount: z.union([z.literal(1), z.literal(4)]).optional()
});

const SamplerSchema = z.strictObject({
    addressModeU: z.enum(["clamp-to-edge", "repeat", "mirror-repeat"]).optional(),
    addressModeV: z.enum(["clamp-to-edge", "repeat", "mirror-repeat"]).optional(),
    addressModeW: z.enum(["clamp-to-edge", "repeat", "mirror-repeat"]).optional(),
    magFilter: z.enum(["nearest", "linear"]).optional(),
    minFilter: z.enum(["nearest", "linear"]).optional(),
    mipmapFilter: z.enum(["nearest", "linear"]).optional(),
    compare: z.enum([
        "never", "less", "equal", "less-equal", "greater",
        "not-equal", "greater-equal", "always"
    ]).optional(),
    maxAnisotropy: z.number().int().min(1).max(16).optional()
});

const ShaderStageSchema = z.strictObject({
    module: z.string().min(1),
    entry: z.string().min(1),
    constants: z.record(z.string(), z.union([z.number(), z.boolean()])).optional()
});

const VertexBufferLayoutSchema = z.strictObject({
    arrayStride: PositiveIntegerSchema,
    stepMode: z.enum(["vertex", "instance"]).optional(),
    attributes: z.array(z.strictObject({
        format: z.string().min(1),
        offset: NonNegativeIntegerSchema,
        shaderLocation: NonNegativeIntegerSchema
    }))
});

const VertexStageSchema = z.strictObject({
    module: z.string().min(1),
    entry: z.string().min(1),
    constants: z.record(z.string(), z.union([z.number(), z.boolean()])).optional(),
    buffers: z.array(VertexBufferLayoutSchema).optional()
});

const FragmentTargetSchema = z.strictObject({
    format: z.union([z.literal("$presentation"), TextureFormatSchema])
});

const FragmentStageSchema = z.strictObject({
    module: z.string().min(1),
    entry: z.string().min(1),
    constants: z.record(z.string(), z.union([z.number(), z.boolean()])).optional(),
    targets: z.array(FragmentTargetSchema).optional()
});

const RenderPipelineSchema = z.strictObject({
    topology: z.enum(TOPOLOGIES).optional(),
    vertex: VertexStageSchema,
    fragment: FragmentStageSchema.optional(),
    primitive: z.strictObject({
        stripIndexFormat: z.enum(["uint16", "uint32"]).optional(),
        frontFace: z.enum(["ccw", "cw"]).optional(),
        cullMode: z.enum(["none", "front", "back"]).optional(),
        unclippedDepth: z.boolean().optional()
    }).optional(),
    depthStencil: z.strictObject({
        format: z.string().min(1),
        depthWriteEnabled: z.boolean().optional(),
        depthCompare: z.enum([
            "never", "less", "equal", "less-equal", "greater",
            "not-equal", "greater-equal", "always"
        ]).optional()
    }).optional(),
    multisample: z.strictObject({
        count: z.union([z.literal(1), z.literal(4)]).optional(),
        mask: z.number().int().min(0).optional(),
        alphaToCoverageEnabled: z.boolean().optional()
    }).optional()
});

const ComputePipelineSchema = z.strictObject({
    compute: ShaderStageSchema
});

const ShaderModuleSchema = z.strictObject({
    code: z.string().min(1)
});

const BindGroupSchema = z.strictObject({ layout: z.string().min(1).optional(), bindings: z.array(z.string().min(1)) });

const ClearValueSchema = z.tuple([
    z.number().finite(),
    z.number().finite(),
    z.number().finite(),
    z.number().finite()
]);

const AttachmentSchema = z.strictObject({
    view: z.string().min(1),
    clearValue: ClearValueSchema.optional(),
    loadOp: z.enum(["load", "clear"]).optional(),
    storeOp: z.enum(["store", "discard"]).optional()
});

const WorkgroupDimensionSchema = z.union([
    NonNegativeIntegerSchema,
    RuntimeReferenceSchema
]);

const ComputeCommandSchema = z.strictObject({
    pipeline: z.string().min(1),
    workgroups: z.tuple([
        WorkgroupDimensionSchema,
        WorkgroupDimensionSchema,
        WorkgroupDimensionSchema
    ]),
    bind: z.array(z.string().min(1)).optional()
});

const DrawSchema = z.union([
    NonNegativeIntegerSchema,
    z.strictObject({
        vertexCount: NonNegativeIntegerSchema,
        instanceCount: NonNegativeIntegerSchema.optional(),
        firstVertex: NonNegativeIntegerSchema.optional(),
        firstInstance: NonNegativeIntegerSchema.optional()
    }),
    z.strictObject({
        indexCount: NonNegativeIntegerSchema,
        instanceCount: NonNegativeIntegerSchema.optional(),
        firstIndex: NonNegativeIntegerSchema.optional(),
        baseVertex: z.number().int().optional(),
        firstInstance: NonNegativeIntegerSchema.optional()
    })
]);

const RenderCommandSchema = z.strictObject({
    pipeline: z.string().min(1),
    buffers: z.array(z.string().min(1)).optional(),
    bind: z.array(z.string().min(1)).optional(),
    draw: DrawSchema,
    attachments: z.array(AttachmentSchema).min(1)
});

const WriteBufferCommandSchema = z.strictObject({
    data: z.union([
        z.array(z.number().finite()),
        RuntimeReferenceSchema
    ]),
    dst: z.string().min(1),
    offset: NonNegativeIntegerSchema.optional()
});

const CopyBufferCommandSchema = z.strictObject({
    src: z.string().min(1),
    dst: z.string().min(1),
    srcOffset: NonNegativeIntegerSchema.optional(),
    dstOffset: NonNegativeIntegerSchema.optional(),
    size: PositiveIntegerSchema.optional()
});

export type RenderPipelineConfig = z.infer<typeof RenderPipelineSchema>;
export type ComputePipelineConfig = z.infer<typeof ComputePipelineSchema>;
export type ShaderModuleConfig = z.infer<typeof ShaderModuleSchema>;
export type BufferConfig = z.infer<typeof BufferSchema>;
export type TextureConfig = z.infer<typeof TextureSchema>;
export type CanvasConfig = z.infer<typeof CanvasSchema>;
export type SamplerConfig = z.infer<typeof SamplerSchema>;
export type BindGroupConfig = z.infer<typeof BindGroupSchema>;
export type RenderCommandConfig = z.infer<typeof RenderCommandSchema>;
export type RenderPassConfig = RenderCommandConfig;
export type ComputeCommandConfig = z.infer<typeof ComputeCommandSchema>;
export type ComputePassConfig = ComputeCommandConfig;
export type WriteBufferCommandConfig = z.infer<typeof WriteBufferCommandSchema>;
export type CopyBufferCommandConfig = z.infer<typeof CopyBufferCommandSchema>;
export type PipelineConfig = RenderPipelineConfig | ComputePipelineConfig;

export type ProgramEntryKind =
    | "renderPipeline"
    | "computePipeline"
    | "shaderModule"
    | "buffer"
    | "texture"
    | "canvas"
    | "sampler"
    | "bindGroup"
    | "commandBuffer";

export interface NamedProgramEntry<K extends ProgramEntryKind, T> {
    /** Runtime-only identity. It is derived from the JSON key and is not serialized. */
    id: string;
    /** Runtime-only display label, also derived from the JSON key. */
    label: string;
    /** Runtime-only inferred kind; users do not write a type property. */
    kind: K;
    config: T;
}

export type ProgramEntry =
    | NamedProgramEntry<"renderPipeline", RenderPipelineConfig>
    | NamedProgramEntry<"computePipeline", ComputePipelineConfig>
    | NamedProgramEntry<"shaderModule", ShaderModuleConfig>
    | NamedProgramEntry<"buffer", BufferConfig>
    | NamedProgramEntry<"texture", TextureConfig>
    | NamedProgramEntry<"canvas", CanvasConfig>
    | NamedProgramEntry<"sampler", SamplerConfig>
    | NamedProgramEntry<"bindGroup", BindGroupConfig>
    | NamedProgramEntry<"commandBuffer", CommandBufferConfig>;

export type ProgramCommand =
    | { id: string; label: string; kind: "computePass"; config: ComputeCommandConfig }
    | { id: string; label: string; kind: "renderPass"; config: RenderCommandConfig }
    | { id: string; label: string; kind: "writeBuffer"; config: WriteBufferCommandConfig }
    | { id: string; label: string; kind: "copyBuffer"; config: CopyBufferCommandConfig };

export interface CommandBufferConfig {
    /** Scheduling metadata. The current preview only accepts zero. */
    frame_interval: number;
    /** Commands are kept in JSON property order. */
    commands: ProgramCommand[];
}

export interface ShaderProgramOptions {
    entries: Record<string, ProgramEntry>;
    commandBuffer: NamedProgramEntry<"commandBuffer", CommandBufferConfig>;
}

export interface ShaderExecutionPlan {
    frameInterval: number;
    draw: {
        vertexCount: number;
        instanceCount: number;
        firstVertex: number;
        firstInstance: number;
    };
    topology: (typeof TOPOLOGIES)[number];
    resolutionScale: (typeof RESOLUTION_SCALES)[number];
    canvasSize: string;
    canvasFormat: "$preferred" | (typeof TEXTURE_FORMATS)[number];
    clearValue: [number, number, number, number];
    loadOp: "load" | "clear";
    storeOp: "store" | "discard";
    vertexEntry: string;
    fragmentEntry: string;
    uniformBufferName: string;
    uniformBufferSize: number;
    shaderModuleLabel: string;
    pipelineLabel: string;
    uniformBufferLabel: string;
    bindGroupLabel: string;
    canvasLabel: string;
    renderCommandLabel: string;
}

const rootSchema = z.record(z.string(), z.unknown());

function isRecord(value: unknown): value is Record<string, unknown> {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function formatIssues(error: z.ZodError): string {
    return error.issues.map(issue => {
        const path = issue.path.length ? issue.path.map(String).join(".") + ": " : "";
        return path + issue.message;
    }).join("\n");
}

function parseWithSchema<T>(
    schema: z.ZodType<T>,
    value: unknown,
    label: string
): T {
    const result = schema.safeParse(value);
    if (!result.success) {
        throw new Error(label + ":\n" + formatIssues(result.error));
    }
    return result.data;
}

function namedEntry<K extends ProgramEntryKind, T>(
    label: string,
    kind: K,
    config: T
): NamedProgramEntry<K, T> {
    // IDs and labels are generated metadata: they are never written to options JSON.
    return { id: label, label, kind, config };
}

function parseNamedEntry(label: string, value: unknown): ProgramEntry {
    if (Array.isArray(value)) {
        throw new Error('Bind group "' + label + '" must define both layout and bindings.');
    }

    if (!isRecord(value)) {
        throw new Error('"' + label + '" must be an object descriptor.');
    }

    if ("bindings" in value) {
        return namedEntry(label, "bindGroup", parseWithSchema(BindGroupSchema, value, label));
    }

    if ("code" in value) {
        return namedEntry(label, "shaderModule", parseWithSchema(ShaderModuleSchema, value, label));
    }

    if ("compute" in value) {
        return namedEntry(label, "computePipeline", parseWithSchema(ComputePipelineSchema, value, label));
    }

    if ("vertex" in value || "fragment" in value) {
        return namedEntry(label, "renderPipeline", parseWithSchema(RenderPipelineSchema, value, label));
    }

    if (
        label === "canvas" ||
        "resolution_scale" in value ||
        (typeof value.size === "string" && CanvasSizeSchema.safeParse(value.size).success && "format" in value)
    ) {
        return namedEntry(label, "canvas", parseWithSchema(CanvasSchema, value, label));
    }

    if (
        "magFilter" in value || "minFilter" in value || "mipmapFilter" in value ||
        "addressModeU" in value || "addressModeV" in value || "addressModeW" in value || "compare" in value
    ) {
        return namedEntry(label, "sampler", parseWithSchema(SamplerSchema, value, label));
    }

    if (typeof value.size === "number") {
        return namedEntry(label, "buffer", parseWithSchema(BufferSchema, value, label));
    }

    if (
        "format" in value || "source" in value ||
        Array.isArray(value.size) || isRecord(value.size) || value.size === "output"
    ) {
        return namedEntry(label, "texture", parseWithSchema(TextureSchema, value, label));
    }

    throw new Error(
        '"' + label + '" does not match a supported WebGPU descriptor. ' +
        "Entry kinds are inferred from their properties; do not add a type or label field."
    );
}

function parseCommand(label: string, value: unknown): ProgramCommand {
    if (!isRecord(value)) {
        throw new Error('Command "' + label + '" must be an object.');
    }

    if ("workgroups" in value && "pipeline" in value) {
        return {
            id: label,
            label,
            kind: "computePass",
            config: parseWithSchema(ComputeCommandSchema, value, 'Command "' + label + '"')
        };
    }

    if ("attachments" in value && "pipeline" in value && "draw" in value) {
        return {
            id: label,
            label,
            kind: "renderPass",
            config: parseWithSchema(RenderCommandSchema, value, 'Command "' + label + '"')
        };
    }

    if ("data" in value && "dst" in value) {
        return {
            id: label,
            label,
            kind: "writeBuffer",
            config: parseWithSchema(WriteBufferCommandSchema, value, 'Command "' + label + '"')
        };
    }

    if ("src" in value && "dst" in value) {
        return {
            id: label,
            label,
            kind: "copyBuffer",
            config: parseWithSchema(CopyBufferCommandSchema, value, 'Command "' + label + '"')
        };
    }

    throw new Error(
        'Cannot infer the operation for command "' + label + '". ' +
        "Expected pipeline/workgroups, pipeline/draw/attachments, data/dst, or src/dst."
    );
}

function expectEntry(
    entries: Record<string, ProgramEntry>,
    reference: string,
    allowedKinds: ProgramEntryKind[],
    location: string
): ProgramEntry {
    const entry = entries[reference];
    if (!entry) {
        throw new Error(location + ' references unknown entry "' + reference + '".');
    }
    if (!allowedKinds.includes(entry.kind)) {
        throw new Error(
            location + ' references "' + reference + '", which is a ' + entry.kind +
            "; expected " + allowedKinds.join(" or ") + "."
        );
    }
    return entry;
}

function validateReferences(
    entries: Record<string, ProgramEntry>,
    commands: ProgramCommand[]
): void {
    for (const [label, entry] of Object.entries(entries)) {
        if (entry.kind === "renderPipeline") {
            expectEntry(entries, entry.config.vertex.module, ["shaderModule"], '"' + label + '".vertex.module');
            if (entry.config.fragment) {
                expectEntry(entries, entry.config.fragment.module, ["shaderModule"], '"' + label + '".fragment.module');
            }
        } else if (entry.kind === "computePipeline") {
            expectEntry(entries, entry.config.compute.module, ["shaderModule"], '"' + label + '".compute.module');
        } else if (entry.kind === "bindGroup") {
            for (const reference of entry.config.bindings) {
                expectEntry(
                    entries,
                    reference,
                    ["buffer", "texture", "sampler"],
                    'Bind group "' + label + '"'
                );
            }
        }
    }

    for (const command of commands) {
        const location = 'Command "' + command.label + '"';

        if (command.kind === "computePass") {
            expectEntry(entries, command.config.pipeline, ["computePipeline"], location + ".pipeline");
            for (const group of command.config.bind ?? []) {
                expectEntry(entries, group, ["bindGroup"], location + ".bind");
            }
        } else if (command.kind === "renderPass") {
            expectEntry(entries, command.config.pipeline, ["renderPipeline"], location + ".pipeline");
            for (const buffer of command.config.buffers ?? []) {
                expectEntry(entries, buffer, ["buffer"], location + ".buffers");
            }
            for (const group of command.config.bind ?? []) {
                expectEntry(entries, group, ["bindGroup"], location + ".bind");
            }
            for (const attachment of command.config.attachments) {
                expectEntry(entries, attachment.view, ["canvas", "texture"], location + ".attachments.view");
            }
        } else if (command.kind === "writeBuffer") {
            expectEntry(entries, command.config.dst, ["buffer"], location + ".dst");
        } else if (command.kind === "copyBuffer") {
            expectEntry(entries, command.config.src, ["buffer"], location + ".src");
            expectEntry(entries, command.config.dst, ["buffer"], location + ".dst");
        }
    }
}

/**
 * Parses the label-keyed WebGPU-oriented JSON document.
 *
 * The public JSON contains no explicit type or label properties. Entry kinds
 * are inferred from descriptor shape and command usage, then recorded as
 * runtime-only metadata for the renderer and future diagram visualizer.
 */
export function parseShaderOptions(source: string): ShaderProgramOptions {
    let parsed: unknown;
    try {
        parsed = JSON.parse(source);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        throw new Error("Invalid JSON in shader options: " + message);
    }

    const rootResult = rootSchema.safeParse(parsed);
    if (!rootResult.success || !isRecord(rootResult.data)) {
        throw new Error("Shader options must be a JSON object.");
    }
    const root = rootResult.data;

    const isCommandBuffer = (value: unknown): value is Record<string, unknown> =>
        isRecord(value) && (
            "frame_interval" in value ||
            Object.values(value).some(command =>
                isRecord(command) && (
                    ("pipeline" in command && ("workgroups" in command || "attachments" in command)) ||
                    ("data" in command && "dst" in command) ||
                    ("src" in command && "dst" in command)
                )
            )
        );

    const commandBuffers = Object.entries(root).filter(([, value]) => isCommandBuffer(value));
    if (commandBuffers.length !== 1) {
        throw new Error("Define exactly one command buffer entry. Its kind is inferred from frame_interval and its command descriptors.");
    }
    const [commandBufferLabel, commandBufferSource] = commandBuffers[0];
    const commandBufferObject = commandBufferSource as Record<string, unknown>;

    const entries = Object.create(null) as Record<string, ProgramEntry>;
    for (const [label, value] of Object.entries(root)) {
        if (label === commandBufferLabel) continue;
        entries[label] = parseNamedEntry(label, value);
    }

    const pipelineNames = Object.entries(entries)
        .filter(([, entry]) => entry.kind === "renderPipeline" || entry.kind === "computePipeline")
        .map(([name]) => name);
    for (const [name, entry] of Object.entries(entries)) {
        if (entry.kind !== "bindGroup") continue;
        const layout = entry.config.layout;
        if (layout === undefined) {
            if (pipelineNames.length !== 1) {
                throw new Error("Bind group " + name + " must specify layout when the program has zero or multiple pipelines.");
            }
            entry.config.layout = pipelineNames[0];
        } else if (!pipelineNames.includes(layout)) {
            throw new Error("Bind group " + name + " references unknown pipeline " + layout + ".");
        }
    }

    const frameInterval = parseWithSchema(
        z.number().int().min(0),
        commandBufferObject.frame_interval ?? 1,
        '"' + commandBufferLabel + '".frame_interval'
    );
    const commands: ProgramCommand[] = [];
    for (const [label, value] of Object.entries(commandBufferObject)) {
        if (label === "frame_interval") continue;
        if (/^(0|[1-9][0-9]*)$/.test(label)) {
            throw new Error('Command labels must be descriptive strings, not integer-like keys, so their JSON order remains unambiguous.');
        }
        commands.push(parseCommand(label, value));
    }

    validateReferences(entries, commands);
    return {
        entries,
        commandBuffer: namedEntry(commandBufferLabel, "commandBuffer", {
            frame_interval: frameInterval,
            commands
        })
    };
}

/**
 * The current preview runner is the first execution target for the new schema:
 * one editor-backed render pipeline, one canvas attachment, and the existing
 * built-in uniform block. Other command/resource kinds are parsed and
 * reference-checked here, but their GPU execution is introduced incrementally.
 */
export function createShaderExecutionPlan(program: ShaderProgramOptions): ShaderExecutionPlan {
    const renderCommands = program.commandBuffer.config.commands.filter(
        command => command.kind === "renderPass"
    );
    const outputCommands = renderCommands.filter(command =>
        command.config.attachments.some(attachment => attachment.view === "canvas")
    );

    if (outputCommands.length !== 1 || renderCommands.length !== 1) {
        throw new Error(
            "The current preview runner requires exactly one render pass targeting the canvas. " +
            "Additional render, compute, copy, and buffer-write commands are schema-supported but not executed yet."
        );
    }

    const renderCommand = outputCommands[0];
    const config = renderCommand.config;
    const pipelineEntry = program.entries[config.pipeline];
    if (!pipelineEntry || pipelineEntry.kind !== "renderPipeline") {
        throw new Error('"' + config.pipeline + '" is not a render pipeline.');
    }

    const pipeline = pipelineEntry.config;
    if (!pipeline.fragment) {
        throw new Error('Render pipeline "' + config.pipeline + '" requires a fragment stage for the canvas preview.');
    }
    if (pipeline.vertex.module !== pipeline.fragment.module) {
        throw new Error("The current preview runner expects vertex and fragment stages to use the same editor module.");
    }

    const moduleEntry = program.entries[pipeline.vertex.module];
    if (!moduleEntry || moduleEntry.kind !== "shaderModule" || moduleEntry.config.code !== "$editor0") {
        throw new Error('Shader module "' + pipeline.vertex.module + '" must use code: "editor 1" for the current editor preview.');
    }

    if ((config.buffers?.length ?? 0) > 0 || (pipeline.vertex.buffers?.length ?? 0) > 0) {
        throw new Error("Vertex-buffer execution is not implemented in the current preview runner yet.");
    }
    if (pipeline.depthStencil || (pipeline.multisample?.count ?? 1) !== 1) {
        throw new Error("Depth/stencil and multisample rendering are not implemented in the current preview runner yet.");
    }
    if (config.attachments.length !== 1 || (pipeline.fragment.targets?.length ?? 1) !== 1) {
        throw new Error("The current preview runner supports one color attachment.");
    }

    if ((config.bind?.length ?? 0) !== 1) {
        throw new Error("The current preview runner expects one bind group containing the built-in uniform buffer.");
    }

    const bindGroupEntry = program.entries[config.bind![0]];
    if (!bindGroupEntry || bindGroupEntry.kind !== "bindGroup" || bindGroupEntry.config.bindings.length !== 1) {
        throw new Error("The current preview runner expects its bind group to contain exactly one uniform buffer.");
    }

    if (bindGroupEntry.config.layout !== config.pipeline) {
        throw new Error('Bind group "' + config.bind![0] + '" must use the active pipeline "' + config.pipeline + '" as its layout.');
    }

    const uniformBufferName = bindGroupEntry.config.bindings[0];
    const uniformBuffer = program.entries[uniformBufferName];
    if (
        !uniformBuffer ||
        uniformBuffer.kind !== "buffer" ||
        uniformBuffer.config.size < 64 ||
        !uniformBuffer.config.usage?.includes("UNIFORM") ||
        !uniformBuffer.config.usage?.includes("COPY_DST")
    ) {
        throw new Error(
            'Resource "' + uniformBufferName + '" must be a 64-byte uniform buffer with UNIFORM and COPY_DST usage.'
        );
    }

    const infoWrites = program.commandBuffer.config.commands.filter(command =>
        command.kind === "writeBuffer" &&
        command.config.dst === uniformBufferName &&
        command.config.data === "$uniforms"
    );
    if (infoWrites.length !== 1) {
        throw new Error(
            'Add exactly one command with data: "$uniforms" and dst: "' + uniformBufferName +
            '" to update the built-in uniform buffer each frame.'
        );
    }

    const renderCommandIndex = program.commandBuffer.config.commands.findIndex(command => command.id === renderCommand.id);
    const uniformWriteIndex = program.commandBuffer.config.commands.findIndex(command =>
        command.kind === "writeBuffer" &&
        command.config.dst === uniformBufferName &&
        command.config.data === "$uniforms"
    );
    if (uniformWriteIndex < 0 || uniformWriteIndex > renderCommandIndex) {
        throw new Error('The "$uniforms" write command must appear before the render command in command-buffer order.');
    }

    const unsupportedCommands = program.commandBuffer.config.commands.filter(command =>
        command.kind !== "renderPass" &&
        !(command.kind === "writeBuffer" &&
            command.config.dst === uniformBufferName &&
            command.config.data === "$uniforms")
    );
    if (unsupportedCommands.length > 0) {
        throw new Error(
            "These commands are validated but not executed by the current preview runner yet: " +
            unsupportedCommands.map(command => command.label).join(", ") + "."
        );
    }

    const canvasEntry = program.entries.canvas;
    const canvas: CanvasConfig = canvasEntry?.kind === "canvas" ? canvasEntry.config : {};
    const attachment = config.attachments.find(item => item.view === "canvas")!;

    // Derived defaults are applied only to the runtime view. They are not written
    // into the source JSON, so saving the options preserves only authored values.
    const targetFormat = pipeline.fragment.targets?.[0]?.format ?? "$presentation";
    let canvasFormat = canvas.format ?? "$preferred";
    if (targetFormat !== "$presentation") {
        if (canvasFormat !== "$preferred" && canvasFormat !== targetFormat) {
            throw new Error("The pipeline target format must match the canvas format.");
        }
        canvasFormat = targetFormat;
    }

    if (typeof config.draw !== "number" && "indexCount" in config.draw) {
        throw new Error("Indexed drawing is not implemented in the current preview runner yet.");
    }

    const draw = typeof config.draw === "number"
        ? {
            vertexCount: config.draw,
            instanceCount: 1,
            firstVertex: 0,
            firstInstance: 0
        }
        : {
            vertexCount: config.draw.vertexCount,
            instanceCount: config.draw.instanceCount ?? 1,
            firstVertex: config.draw.firstVertex ?? 0,
            firstInstance: config.draw.firstInstance ?? 0
        };

    if (!Number.isInteger(draw.vertexCount) || draw.vertexCount < 0) {
        throw new Error("draw must specify a non-negative vertex count.");
    }

    if (!Number.isInteger(program.commandBuffer.config.frame_interval) || program.commandBuffer.config.frame_interval < 0) {
        throw new Error('Invalid command buffer frame_interval.');
    }

    return {
        frameInterval: program.commandBuffer.config.frame_interval,
        draw,
        topology: pipeline.topology ?? "triangle-list",
        resolutionScale: canvas.resolution_scale ?? 1,
        canvasSize: canvas.size ?? "100%",
        canvasFormat,
        clearValue: attachment.clearValue ?? [0, 0, 0, 1],
        loadOp: attachment.loadOp ?? "clear",
        storeOp: attachment.storeOp ?? "store",
        vertexEntry: pipeline.vertex.entry,
        fragmentEntry: pipeline.fragment.entry,
        uniformBufferName,
        uniformBufferSize: uniformBuffer.config.size,
        shaderModuleLabel: moduleEntry.label,
        pipelineLabel: pipelineEntry.label,
        uniformBufferLabel: uniformBuffer.label,
        bindGroupLabel: bindGroupEntry.label,
        canvasLabel: canvasEntry?.label ?? "canvas",
        renderCommandLabel: renderCommand.label
    };
}
