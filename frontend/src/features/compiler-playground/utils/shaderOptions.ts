import { z } from "zod";
import {
    BindGroupSchema,
    BufferSchema,
    CanvasSchema,
    CanvasSizeSchema,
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
    NamedProgramEntry,
    ProgramCommand,
    ProgramEntry,
    ProgramEntryKind,
    ShaderProgramOptions
} from "./shaderOptionsSchema";

export * from "./shaderOptionsSchema";
export { createShaderExecutionPlan } from "./shaderExecutionPlan";
export type { ShaderExecutionPlan } from "./shaderExecutionPlan";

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
                const resource = expectEntry(
                    entries,
                    reference,
                    ["buffer", "texture", "sampler"],
                    'Bind group "' + label + '"'
                );
                if (resource.kind === "texture" && resource.config.usage &&
                    !resource.config.usage.includes("TEXTURE_BINDING")) {
                    throw new Error('Texture "' + reference + '" needs TEXTURE_BINDING usage for bind group "' + label + '".');
                }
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
            if (command.config.indexBuffer) {
                expectEntry(entries, command.config.indexBuffer.buffer, ["buffer"], location + ".indexBuffer");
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
