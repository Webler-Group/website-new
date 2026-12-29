const shaderFlagsForUsage = (names, constants, defaults) =>
    (names === undefined ? defaults : names).reduce((flags, name) => {
        const flag = constants[name];
        if (typeof flag !== "number") throw new Error("Unsupported GPU usage flag: " + name);
        return flags | flag;
    }, 0);

const createShaderGpuResources = ({
    device,
    canvas,
    context,
    entries,
    commands,
    editorSource,
    presentationFormat,
    showCompilationErrors
}) => {
        const buffers = new Map();
        const textures = new Map();
        const textureBitmaps = new Map();
        const samplers = new Map();
        const shaderModules = new Map();
        const pipelines = new Map();
        const bindGroups = new Map();
        const outputTextureNames = [];

        function getEntry(name, kind) {
            const entry = entries[name];
            if (!entry || (kind && entry.kind !== kind)) {
                throw new Error('Entry "' + name + '" is missing or is not a ' + (kind || "resource") + ".");
            }
            return entry;
        }

        function bufferUsage(config) {
            return shaderFlagsForUsage(config.usage, GPUBufferUsage, [
                "COPY_SRC", "COPY_DST", "INDEX", "VERTEX",
                "UNIFORM", "STORAGE", "INDIRECT"
            ]);
        }

        function textureUsage(name, config) {
            const inferredUsage = ["TEXTURE_BINDING"];
            if (config.source && config.source.type === "url") inferredUsage.push("COPY_DST");
            const usedAsAttachment = commands.some(command =>
                command.kind === "renderPass" &&
                command.config.attachments.some(attachment => attachment.view === name)
            );
            if (usedAsAttachment) inferredUsage.push("RENDER_ATTACHMENT");
            return shaderFlagsForUsage(config.usage, GPUTextureUsage, inferredUsage);
        }

        async function createBuffer(name, config) {
            let initialData = null;
            if (config.source && config.source.type === "data") {
                initialData = new Float32Array(config.source.data);
            } else if (config.source && config.source.type === "url") {
                const response = await fetch(config.source.url);
                if (!response.ok) throw new Error('Fetching buffer "' + name + '" failed with HTTP ' + response.status + ".");
                initialData = await response.arrayBuffer();
            }

            if (initialData && initialData.byteLength > config.size) {
                throw new Error('Initial data for buffer "' + name + '" exceeds its declared size.');
            }

            const mappedAtCreation = Boolean(config.mappedAtCreation || initialData);
            const buffer = device.createBuffer({
                label: name,
                size: config.size,
                usage: bufferUsage(config),
                mappedAtCreation
            });

            if (mappedAtCreation) {
                if (initialData) {
                    const bytes = initialData instanceof ArrayBuffer
                        ? new Uint8Array(initialData)
                        : new Uint8Array(initialData.buffer, initialData.byteOffset, initialData.byteLength);
                    new Uint8Array(buffer.getMappedRange()).set(bytes);
                }
                buffer.unmap();
            }
            buffers.set(name, buffer);
        }

        function textureSize(config, bitmap) {
            if (config.size === "output" || (config.size === undefined && !bitmap)) {
                return [canvas.width, canvas.height, 1];
            }
            if (config.size === undefined && bitmap) return [bitmap.width, bitmap.height, 1];
            if (Array.isArray(config.size)) return [config.size[0], config.size[1], 1];
            return [
                config.size.width,
                config.size.height,
                config.size.depthOrArrayLayers === undefined ? 1 : config.size.depthOrArrayLayers
            ];
        }

        function createTexture(name, config) {
            const bitmap = textureBitmaps.get(name) || null;
            const size = textureSize(config, bitmap);
            const texture = device.createTexture({
                label: name,
                size,
                format: config.format || "rgba8unorm",
                usage: textureUsage(name, config),
                dimension: config.dimension || "2d",
                mipLevelCount: config.mipLevelCount || 1,
                sampleCount: config.sampleCount || 1
            });

            if (bitmap) {
                device.queue.copyExternalImageToTexture(
                    { source: bitmap },
                    { texture },
                    [Math.min(bitmap.width, size[0]), Math.min(bitmap.height, size[1]), 1]
                );
            }
            textures.set(name, texture);
            return texture;
        }

        async function createTextures() {
            for (const [name, entry] of Object.entries(entries)) {
                if (entry.kind !== "texture") continue;
                if (entry.config.source && entry.config.source.type === "url") {
                    const response = await fetch(entry.config.source.url);
                    if (!response.ok) throw new Error('Fetching texture "' + name + '" failed with HTTP ' + response.status + ".");
                    textureBitmaps.set(name, await createImageBitmap(await response.blob()));
                }
                if (entry.config.size === "output" || (entry.config.size === undefined && !textureBitmaps.has(name))) {
                    outputTextureNames.push(name);
                }
                createTexture(name, entry.config);
            }
        }

        function createSamplers() {
            for (const [name, entry] of Object.entries(entries)) {
                if (entry.kind === "sampler") {
                    samplers.set(name, device.createSampler({ label: name, ...entry.config }));
                }
            }
        }

        async function createShaderModules() {
            const diagnostics = [];
            for (const [name, entry] of Object.entries(entries)) {
                if (entry.kind !== "shaderModule") continue;
                const editable = entry.config.code === "$editor0";
                const code = editable ? editorSource : entry.config.code;
                const module = device.createShaderModule({ label: name, code });
                shaderModules.set(name, module);
                const info = await module.getCompilationInfo();
                for (const message of info.messages) {
                    if (message.type === "error") diagnostics.push({ ...message, moduleLabel: name, editable });
                }
            }
            return !showCompilationErrors(diagnostics);
        }

        function formatForTarget(format) {
            return format === "$presentation" ? presentationFormat : format;
        }

        function inferTargets(pipelineName) {
            const command = commands.find(item =>
                item.kind === "renderPass" && item.config.pipeline === pipelineName
            );
            if (!command) return [];
            return command.config.attachments.map(attachment => {
                const target = getEntry(attachment.view);
                return { format: target.kind === "canvas" ? presentationFormat : target.config.format || "rgba8unorm" };
            });
        }

        async function createPipelines() {
            for (const [name, entry] of Object.entries(entries)) {
                if (entry.kind === "computePipeline") {
                    const stage = entry.config.compute;
                    pipelines.set(name, await device.createComputePipelineAsync({
                        label: name,
                        layout: "auto",
                        compute: {
                            module: shaderModules.get(stage.module),
                            entryPoint: stage.entry,
                            ...(stage.constants ? { constants: stage.constants } : {})
                        }
                    }));
                    continue;
                }

                if (entry.kind !== "renderPipeline") continue;
                const config = entry.config;
                const vertex = config.vertex;
                const fragment = config.fragment ? {
                    module: shaderModules.get(config.fragment.module),
                    entryPoint: config.fragment.entry,
                    ...(config.fragment.constants ? { constants: config.fragment.constants } : {}),
                    targets: config.fragment.targets
                        ? config.fragment.targets.map(target => ({ format: formatForTarget(target.format) }))
                        : inferTargets(name)
                } : undefined;

                pipelines.set(name, await device.createRenderPipelineAsync({
                    label: name,
                    layout: "auto",
                    vertex: {
                        module: shaderModules.get(vertex.module),
                        entryPoint: vertex.entry,
                        ...(vertex.constants ? { constants: vertex.constants } : {}),
                        ...(vertex.buffers ? { buffers: vertex.buffers } : {})
                    },
                    ...(fragment ? { fragment } : {}),
                    primitive: {
                        topology: config.topology || "triangle-list",
                        ...(config.primitive || {})
                    }
                }));
            }
        }

        function bindGroupUse(name) {
            for (const command of commands) {
                if (command.kind !== "computePass" && command.kind !== "renderPass") continue;
                const index = (command.config.bind || []).indexOf(name);
                if (index >= 0) return { pipeline: command.config.pipeline, index };
            }
            return null;
        }

        function bindingResource(name) {
            const entry = getEntry(name);
            if (entry.kind === "buffer") return { buffer: buffers.get(name) };
            if (entry.kind === "texture") return textures.get(name).createView();
            if (entry.kind === "sampler") return samplers.get(name);
            throw new Error('Entry "' + name + '" cannot be bound to a shader.');
        }

        function rebuildBindGroups() {
            bindGroups.clear();
            for (const [name, entry] of Object.entries(entries)) {
                if (entry.kind !== "bindGroup") continue;
                const use = bindGroupUse(name);
                if (!use) continue;
                const pipeline = pipelines.get(use.pipeline);
                const groupLayout = pipeline.getBindGroupLayout(use.index);
                const groupEntries = entry.config.bindings.map((resource, binding) => ({
                    binding,
                    resource: bindingResource(resource)
                }));
                bindGroups.set(name, device.createBindGroup({
                    label: name,
                    layout: groupLayout,
                    entries: groupEntries
                }));
            }
        }

        async function prepareProgram() {
            for (const [name, entry] of Object.entries(entries)) {
                if (entry.kind === "buffer") await createBuffer(name, entry.config);
            }
            await createTextures();
            createSamplers();
            if (!(await createShaderModules())) return false;
            await createPipelines();
            rebuildBindGroups();
            return true;
        }

        function textureObject(name) {
            const entry = getEntry(name);
            if (entry.kind === "canvas") return context.getCurrentTexture();
            if (entry.kind === "texture") return textures.get(name);
            throw new Error('Attachment "' + name + '" is not a texture.');
        }

        function recreateOutputTextures() {
            const previous = [];
            for (const name of outputTextureNames) {
                const oldTexture = textures.get(name);
                createTexture(name, getEntry(name, "texture").config);
                if (oldTexture) previous.push(oldTexture);
            }
            if (outputTextureNames.length) {
                rebuildBindGroups();
                device.queue.onSubmittedWorkDone().then(
                    () => previous.forEach(texture => texture.destroy()),
                    () => previous.forEach(texture => texture.destroy())
                );
            }
        }

    function destroy() {
        for (const buffer of buffers.values()) buffer.destroy();
        for (const texture of textures.values()) texture.destroy();
        for (const bitmap of textureBitmaps.values()) bitmap.close();
    }

    return {
        buffers,
        textures,
        pipelines,
        bindGroups,
        getEntry,
        prepareProgram,
        textureObject,
        recreateOutputTextures,
        destroy
    };
};
