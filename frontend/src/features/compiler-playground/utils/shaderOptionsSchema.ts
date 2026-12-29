import { z } from "zod";

/**
 * The public options document deliberately uses labels as object keys.
 * The parser adds id/kind/label metadata in memory; these derived fields are
 * never serialized back into the user's JSON.
 */

export const RESOLUTION_SCALES = [2, 1, 0.5, 0.25, 0.125] as const;

export const BUFFER_USAGES = [
    "MAP_READ", "MAP_WRITE", "COPY_SRC", "COPY_DST", "INDEX",
    "VERTEX", "UNIFORM", "STORAGE", "INDIRECT", "QUERY_RESOLVE"
] as const;

export const TEXTURE_USAGES = [
    "COPY_SRC", "COPY_DST", "TEXTURE_BINDING",
    "STORAGE_BINDING", "RENDER_ATTACHMENT"
] as const;

export const TEXTURE_FORMATS = [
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

export const TOPOLOGIES = [
    "point-list", "line-list", "line-strip", "triangle-list", "triangle-strip"
] as const;

export const RuntimeReferenceSchema = z.string().regex(
    /^\$[A-Za-z_][A-Za-z0-9_.]*(?:\[\d+\])?$/,
    "Runtime references must start with '$' and contain a valid identifier."
);

export const PositiveIntegerSchema = z.number().int().positive();
export const NonNegativeIntegerSchema = z.number().int().min(0);
export const TextureFormatSchema = z.enum(TEXTURE_FORMATS);
export const BufferUsageSchema = z.enum(BUFFER_USAGES);
export const TextureUsageSchema = z.enum(TEXTURE_USAGES);

export const BufferSourceSchema = z.union([
    z.strictObject({ type: z.literal("url"), url: z.url() }),
    z.strictObject({ type: z.literal("data"), data: z.array(z.number().finite()) })
]);

export const BufferSchema = z.strictObject({
    size: PositiveIntegerSchema.multipleOf(4),
    usage: z.array(BufferUsageSchema).optional(),
    mappedAtCreation: z.boolean().optional(),
    source: BufferSourceSchema.optional()
});

export const TextureSourceSchema = z.union([
    z.strictObject({ type: z.literal("url"), url: z.url() })
]);

export const TextureSizeSchema = z.union([
    z.literal("output"),
    z.tuple([PositiveIntegerSchema, PositiveIntegerSchema]),
    z.strictObject({
        width: PositiveIntegerSchema,
        height: PositiveIntegerSchema,
        depthOrArrayLayers: PositiveIntegerSchema.optional()
    })
]);

export const TextureSchema = z.strictObject({
    size: TextureSizeSchema.optional(),
    format: TextureFormatSchema.optional(),
    usage: z.array(TextureUsageSchema).optional(),
    dimension: z.enum(["1d", "2d", "3d"]).optional(),
    mipLevelCount: PositiveIntegerSchema.optional(),
    sampleCount: z.union([z.literal(1), z.literal(4)]).optional(),
    source: TextureSourceSchema.optional()
}).refine(
    texture => texture.size !== undefined || texture.source !== undefined,
    { error: "A texture descriptor must define either 'size' or 'source'." }
);

export const CanvasSizeSchema = z.string().regex(
    /^\d+(?:\.\d+)?(?:px|%|vw|vh|vmin|vmax)$/,
    "Canvas size must be a CSS length such as '100%', '100vmin', or '640px'."
);

export const CanvasSchema = z.strictObject({
    size: CanvasSizeSchema.optional(),
    resolution_scale: z.union([z.literal(2), z.literal(1), z.literal(0.5), z.literal(0.25), z.literal(0.125)]).optional(),
    format: z.union([z.literal("$preferred"), TextureFormatSchema]).optional(),
    usage: z.array(TextureUsageSchema).optional(),
    dimension: z.enum(["1d", "2d", "3d"]).optional(),
    mipLevelCount: PositiveIntegerSchema.optional(),
    sampleCount: z.union([z.literal(1), z.literal(4)]).optional()
});

export const SamplerSchema = z.strictObject({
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
}).refine(
    sampler => Object.values(sampler).some(value => value !== undefined),
    { error: "A sampler descriptor must define at least one sampler property." }
);

export const ShaderStageSchema = z.strictObject({
    module: z.string().min(1),
    entry: z.string().min(1),
    constants: z.record(z.string(), z.union([z.number(), z.boolean()])).optional()
});

export const VertexBufferLayoutSchema = z.strictObject({
    arrayStride: PositiveIntegerSchema,
    stepMode: z.enum(["vertex", "instance"]).optional(),
    attributes: z.array(z.strictObject({
        format: z.string().min(1),
        offset: NonNegativeIntegerSchema,
        shaderLocation: NonNegativeIntegerSchema
    }))
});

export const VertexStageSchema = z.strictObject({
    module: z.string().min(1),
    entry: z.string().min(1),
    constants: z.record(z.string(), z.union([z.number(), z.boolean()])).optional(),
    buffers: z.array(VertexBufferLayoutSchema).optional()
});

export const FragmentTargetSchema = z.strictObject({
    format: z.union([z.literal("$presentation"), TextureFormatSchema])
});

export const FragmentStageSchema = z.strictObject({
    module: z.string().min(1),
    entry: z.string().min(1),
    constants: z.record(z.string(), z.union([z.number(), z.boolean()])).optional(),
    targets: z.array(FragmentTargetSchema).optional()
});

export const RenderPipelineSchema = z.strictObject({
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

export const ComputePipelineSchema = z.strictObject({
    compute: ShaderStageSchema
});

export const ShaderModuleSchema = z.strictObject({
    code: z.string().min(1)
});

export const BindGroupSchema = z.strictObject({ layout: z.string().min(1).optional(), bindings: z.array(z.string().min(1)) });

export const ClearValueSchema = z.tuple([
    z.number().finite(),
    z.number().finite(),
    z.number().finite(),
    z.number().finite()
]);

export const AttachmentSchema = z.strictObject({
    view: z.string().min(1),
    clearValue: ClearValueSchema.optional(),
    loadOp: z.enum(["load", "clear"]).optional(),
    storeOp: z.enum(["store", "discard"]).optional()
});

export const WorkgroupDimensionSchema = z.union([
    NonNegativeIntegerSchema,
    RuntimeReferenceSchema
]);

export const ComputeCommandSchema = z.strictObject({
    pipeline: z.string().min(1),
    workgroups: z.tuple([
        WorkgroupDimensionSchema,
        WorkgroupDimensionSchema,
        WorkgroupDimensionSchema
    ]),
    bind: z.array(z.string().min(1)).optional()
});

export const DrawSchema = z.union([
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

export const IndexBufferSchema = z.strictObject({
    buffer: z.string().min(1),
    format: z.enum(["uint16", "uint32"]),
    offset: NonNegativeIntegerSchema.optional(),
    size: PositiveIntegerSchema.optional()
});

export const RenderCommandSchema = z.strictObject({
    pipeline: z.string().min(1),
    buffers: z.array(z.string().min(1)).optional(),
    indexBuffer: IndexBufferSchema.optional(),
    bind: z.array(z.string().min(1)).optional(),
    draw: DrawSchema,
    attachments: z.array(AttachmentSchema).min(1)
});

export const WriteBufferCommandSchema = z.strictObject({
    data: z.union([
        z.array(z.number().finite()),
        RuntimeReferenceSchema
    ]),
    dst: z.string().min(1),
    offset: NonNegativeIntegerSchema.optional()
});

export const CopyBufferCommandSchema = z.strictObject({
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
    /** Zero runs once; positive values run every N animation frames. */
    frame_interval: number;
    /** Commands are kept in JSON property order. */
    commands: ProgramCommand[];
}

export interface ShaderProgramOptions {
    entries: Record<string, ProgramEntry>;
    commandBuffer: NamedProgramEntry<"commandBuffer", CommandBufferConfig>;
}
