(async () => {
    const configElement = document.getElementById("shader-config");
    const { editorSource, program } = JSON.parse(configElement.textContent || "{}");
    const { entries, commandBuffer } = program;
    const commands = commandBuffer.config.commands;
    const canvasEntry = entries.canvas;
    const canvasConfig = canvasEntry && canvasEntry.kind === "canvas" ? canvasEntry.config : {};
    const frameInterval = commandBuffer.config.frame_interval;
    const canvas = document.getElementById("shader-canvas");
    canvas.style.width = canvasConfig.size || "100%";
    canvas.style.height = canvasConfig.size || "100%";
    const resolutionScaleSelect = document.getElementById("shader-resolution-scale");
    let resolutionScale = canvasConfig.resolution_scale === undefined ? 1 : canvasConfig.resolution_scale;
    resolutionScaleSelect.value = String(resolutionScale);
    resolutionScaleSelect.addEventListener("change", () => {
        const selectedScale = Number(resolutionScaleSelect.value);
        if ([2, 1, 0.5, 0.25, 0.125].includes(selectedScale)) resolutionScale = selectedScale;
    });

    const status = document.getElementById("shader-status");
    const errorElement = document.getElementById("shader-error");
    const shaderStartTime = performance.now();

    function showError(message) {
        status.textContent = "Shader stopped.";
        errorElement.replaceChildren();
        const row = document.createElement("div");
        row.textContent = String(message);
        errorElement.appendChild(row);
        errorElement.hidden = false;
    }

    function assertExecutorSupportsProgram() {
        for (const [name, entry] of Object.entries(entries)) {
            if (entry.kind === "renderPipeline") {
                if (entry.config.depthStencil) {
                    throw new Error("Depth/stencil pipeline state is not supported by the current preview executor.");
                }
                if ((entry.config.multisample && entry.config.multisample.count || 1) !== 1) {
                    throw new Error("Multisampled render pipelines are not supported by the current preview executor.");
                }
            }

            if (entry.kind === "shaderModule" && entry.config.code.startsWith("$") && entry.config.code !== "$editor0") {
                throw new Error(
                    'Shader module "' + name + '" references an unavailable editor source "' +
                    entry.config.code + '". Only "$editor0" is currently available.'
                );
            }

            if (entry.kind === "texture" && entry.config.source && entry.config.source.type === "url" &&
                (entry.config.sampleCount || 1) !== 1) {
                throw new Error('Image-backed texture "' + name + '" must have sampleCount 1.');
            }
        }

        for (const command of commands) {
            if (command.kind === "computePass" && command.config.workgroups.some(value => typeof value === "string")) {
                const reference = command.config.workgroups.find(value => typeof value === "string");
                throw new Error(
                    'Runtime value "' + reference +
                    '" is not defined. Numeric input controls have not been added yet.'
                );
            }

            if (command.kind === "writeBuffer" && typeof command.config.data === "string" &&
                command.config.data !== "$uniforms") {
                throw new Error(
                    'Runtime value "' + command.config.data +
                    '" is not defined. Only "$uniforms" is currently available as a runtime write source.'
                );
            }
        }
    }

    function showCompilationErrors(messages) {
        const errors = messages.filter(message => message.type === "error");
        if (errors.length === 0) return false;
        status.textContent = "WGSL compilation failed.";
        errorElement.replaceChildren();

        for (const diagnostic of errors) {
            const row = document.createElement("div");
            if (diagnostic.moduleLabel) {
                const moduleName = document.createElement("strong");
                moduleName.textContent = diagnostic.moduleLabel + ": ";
                row.appendChild(moduleName);
            }
            if (diagnostic.editable && Number.isInteger(diagnostic.lineNum) && diagnostic.lineNum > 0) {
                const link = document.createElement("button");
                link.type = "button";
                link.className = "shader-error-location";
                link.textContent = "WGSL:" + diagnostic.lineNum +
                    (diagnostic.linePos ? ":" + diagnostic.linePos : "");
                link.addEventListener("click", () => {
                    window.parent.postMessage({ wgslLocation: diagnostic.lineNum }, "*");
                });
                row.appendChild(link);
            }
            row.appendChild(document.createTextNode(diagnostic.message));
            errorElement.appendChild(row);
        }
        errorElement.hidden = false;
        return true;
    }

    try {
        assertExecutorSupportsProgram();
    } catch (error) {
        showError(error instanceof Error ? error.message : String(error));
        return;
    }

    if (!navigator.gpu) {
        showError("WebGPU is not available in this browser. Use a browser with WebGPU enabled and open the site in a secure context (HTTPS or localhost).");
        return;
    }

    let device;
    try {
        const adapter = await navigator.gpu.requestAdapter();
        if (!adapter) {
            showError("WebGPU could not obtain a GPU adapter.");
            return;
        }

        device = await adapter.requestDevice({
            label: "WGSL Preview Device",
            defaultQueue: { label: "WGSL Preview Queue" }
        });

        let frame = 0;
        let playbackFrame = 0;
        let schedulerFrame = 0;
        let disposed = false;

        device.lost.then(info => {
            if (info.reason !== "destroyed") {
                disposed = true;
                cancelAnimationFrame(frame);
                showError("The WebGPU device was lost: " + (info.message || info.reason || "unknown reason"));
            }
        });

        const context = canvas.getContext("webgpu");
        if (!context) {
            showError("This browser does not provide a WebGPU canvas context.");
            device.destroy();
            return;
        }

        const preferredFormat = navigator.gpu.getPreferredCanvasFormat();
        const presentationFormat = resolvePresentationFormat(preferredFormat);
        validateResolvedAttachmentFormats(presentationFormat);

        function resolvePresentationFormat(preferredFormat) {
            let format = canvasConfig.format || "$preferred";
            const inferredFormats = new Set();

            for (const command of commands) {
                if (command.kind !== "renderPass") continue;
                const pipeline = entries[command.config.pipeline];
                if (!pipeline || pipeline.kind !== "renderPipeline" || !pipeline.config.fragment ||
                    !pipeline.config.fragment.targets) continue;

                command.config.attachments.forEach((attachment, index) => {
                    if (entries[attachment.view] && entries[attachment.view].kind === "canvas") {
                        const targetFormat = pipeline.config.fragment.targets[index] &&
                            pipeline.config.fragment.targets[index].format;
                        if (targetFormat && targetFormat !== "$presentation") inferredFormats.add(targetFormat);
                    }
                });
            }

            if (inferredFormats.size > 1) {
                throw new Error("The preview canvas cannot use multiple fragment-target formats.");
            }

            if (inferredFormats.size === 1) {
                const inferredFormat = Array.from(inferredFormats)[0];
                if (format !== "$preferred" && format !== inferredFormat) {
                    throw new Error("The pipeline target format must match the canvas format.");
                }
                if (format === "$preferred") format = inferredFormat;
            }

            return format === "$preferred" ? preferredFormat : format;
        }

        function validateResolvedAttachmentFormats(presentationFormat) {
            for (const command of commands) {
                if (command.kind !== "renderPass") continue;
                const pipeline = entries[command.config.pipeline];
                if (!pipeline || pipeline.kind !== "renderPipeline" || !pipeline.config.fragment ||
                    !pipeline.config.fragment.targets) continue;

                command.config.attachments.forEach((attachment, index) => {
                    const target = entries[attachment.view];
                    const actualFormat = target && target.kind === "canvas"
                        ? presentationFormat
                        : target && target.kind === "texture"
                            ? (target.config.format || "rgba8unorm")
                            : undefined;
                    const targetConfig = pipeline.config.fragment.targets[index];
                    if (!targetConfig || !actualFormat) return;
                    const expectedFormat = targetConfig.format === "$presentation"
                        ? presentationFormat
                        : targetConfig.format;
                    if (expectedFormat !== actualFormat) {
                        throw new Error(
                            'Attachment "' + attachment.view + '" has format "' + actualFormat +
                            '", but pipeline "' + command.config.pipeline + '" expects "' + expectedFormat + '".'
                        );
                    }
                });
            }
        }

        function flagsForUsage(names, constants, defaults) {
            return (names === undefined ? defaults : names).reduce((flags, name) => {
                const flag = constants[name];
                if (typeof flag !== "number") throw new Error("Unsupported GPU usage flag: " + name);
                return flags | flag;
            }, 0);
        }

        context.configure({
            device,
            format: presentationFormat,
            alphaMode: "opaque",
            usage: flagsForUsage(
                canvasEntry && canvasEntry.kind === "canvas" ? canvasEntry.config.usage : undefined,
                GPUTextureUsage,
                ["RENDER_ATTACHMENT"]
            )
        });

        function resizeCanvas() {
            const rect = canvas.getBoundingClientRect();
            const requestedRatio = (window.devicePixelRatio || 1) * resolutionScale;
            const maxRatio = device.limits.maxTextureDimension2D / Math.max(rect.width, rect.height, 1);
            const pixelRatio = Math.min(requestedRatio, maxRatio);
            const width = Math.max(1, Math.round(rect.width * pixelRatio));
            const height = Math.max(1, Math.round(rect.height * pixelRatio));
            const changed = canvas.width !== width || canvas.height !== height;
            if (changed) {
                canvas.width = width;
                canvas.height = height;
            }
            return { changed, capped: pixelRatio < requestedRatio };
        }

        resizeCanvas();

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
            return flagsForUsage(config.usage, GPUBufferUsage, [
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
            return flagsForUsage(config.usage, GPUTextureUsage, inferredUsage);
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
                if ((config.sampleCount || 1) !== 1) {
                    texture.destroy();
                    throw new Error('Image-backed texture "' + name + '" must have sampleCount 1.');
                }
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

        const mouse = {
            isDown: false,
            pointerId: null,
            x: -1,
            y: -1,
            clickX: -1,
            clickY: -1
        };

        function updateMousePosition(event) {
            const rect = canvas.getBoundingClientRect();
            const scaleX = canvas.width / Math.max(rect.width, 1);
            const scaleY = canvas.height / Math.max(rect.height, 1);
            mouse.x = Math.min(Math.max((event.clientX - rect.left) * scaleX, 0), canvas.width);
            mouse.y = Math.min(Math.max((event.clientY - rect.top) * scaleY, 0), canvas.height);
        }

        function handlePointerDown(event) {
            if (event.pointerType !== "mouse" || event.button !== 0) return;
            mouse.isDown = true;
            mouse.pointerId = event.pointerId;
            updateMousePosition(event);
            mouse.clickX = mouse.x;
            mouse.clickY = mouse.y;
            try { canvas.setPointerCapture(event.pointerId); } catch { /* Pointer capture is best-effort. */ }
        }
        function handlePointerMove(event) {
            if (mouse.isDown && event.pointerId === mouse.pointerId) updateMousePosition(event);
        }
        function handlePointerUp(event) {
            if (event.pointerId !== mouse.pointerId) return;
            updateMousePosition(event);
            mouse.isDown = false;
            mouse.pointerId = null;
        }
        function handleLostPointerCapture(event) {
            if (event.pointerId !== mouse.pointerId) return;
            mouse.isDown = false;
            mouse.pointerId = null;
        }

        canvas.addEventListener("pointerdown", handlePointerDown);
        canvas.addEventListener("pointermove", handlePointerMove);
        canvas.addEventListener("pointerup", handlePointerUp);
        canvas.addEventListener("pointercancel", handlePointerUp);
        canvas.addEventListener("lostpointercapture", handleLostPointerCapture);

        const uniformData = new ArrayBuffer(64);
        const uniformFloats = new Float32Array(uniformData);
        const uniformUint32 = new Uint32Array(uniformData);

        function updateUniforms(timestamp) {
            uniformFloats[0] = (timestamp - shaderStartTime) / 1000;
            uniformFloats[4] = canvas.width;
            uniformFloats[5] = canvas.height;
            uniformFloats[6] = canvas.width / canvas.height;
            uniformFloats[8] = mouse.isDown ? mouse.x : -1;
            uniformFloats[9] = mouse.isDown ? mouse.y : -1;
            uniformFloats[10] = mouse.clickX;
            uniformFloats[11] = mouse.clickY;
            uniformUint32[12] = playbackFrame;
        }

        function setPassBindGroups(pass, command) {
            (command.bind || []).forEach((name, index) => {
                const bindGroup = bindGroups.get(name);
                if (!bindGroup) throw new Error('Bind group "' + name + '" was not created.');
                pass.setBindGroup(index, bindGroup);
            });
        }

        function executeCommandBuffer() {
            let encoder = null;
            const flush = () => {
                if (!encoder) return;
                device.queue.submit([encoder.finish({ label: "WGSL Preview Command Segment" })]);
                encoder = null;
            };
            const getEncoder = () => {
                if (!encoder) encoder = device.createCommandEncoder({ label: "WGSL Preview Command Encoder" });
                return encoder;
            };

            for (const command of commands) {
                const config = command.config;
                switch (command.kind) {
                    case "writeBuffer": {
                        // Queue writes are not encoder commands: submit preceding work first.
                        flush();
                        const destination = buffers.get(config.dst);
                        const data = config.data === "$uniforms" ? uniformData : new Float32Array(config.data);
                        device.queue.writeBuffer(destination, config.offset || 0, data);
                        break;
                    }
                    case "copyBuffer": {
                        const source = buffers.get(config.src);
                        const destination = buffers.get(config.dst);
                        const sourceSize = getEntry(config.src, "buffer").config.size;
                        const destinationSize = getEntry(config.dst, "buffer").config.size;
                        const sourceOffset = config.srcOffset || 0;
                        const destinationOffset = config.dstOffset || 0;
                        const size = config.size === undefined
                            ? Math.min(sourceSize - sourceOffset, destinationSize - destinationOffset)
                            : config.size;
                        getEncoder().copyBufferToBuffer(source, sourceOffset, destination, destinationOffset, size);
                        break;
                    }
                    case "computePass": {
                        const pipeline = pipelines.get(config.pipeline);
                        const pass = getEncoder().beginComputePass({ label: command.label });
                        pass.setPipeline(pipeline);
                        setPassBindGroups(pass, config);
                        pass.dispatchWorkgroups(config.workgroups[0], config.workgroups[1], config.workgroups[2]);
                        pass.end();
                        break;
                    }
                    case "renderPass": {
                        const colorAttachments = config.attachments.map(attachment => {
                            const clear = attachment.clearValue || [0, 0, 0, 1];
                            return {
                                view: textureObject(attachment.view).createView(),
                                clearValue: { r: clear[0], g: clear[1], b: clear[2], a: clear[3] },
                                loadOp: attachment.loadOp || "clear",
                                storeOp: attachment.storeOp || "store"
                            };
                        });
                        const pass = getEncoder().beginRenderPass({
                            label: command.label,
                            colorAttachments
                        });
                        pass.setPipeline(pipelines.get(config.pipeline));
                        setPassBindGroups(pass, config);

                        (config.buffers || []).forEach((name, index) => {
                            pass.setVertexBuffer(index, buffers.get(name));
                        });

                        const draw = config.draw;
                        if (typeof draw !== "number" && "indexCount" in draw) {
                            const index = config.indexBuffer;
                            pass.setIndexBuffer(
                                buffers.get(index.buffer),
                                index.format,
                                index.offset || 0,
                                index.size
                            );
                            pass.drawIndexed(
                                draw.indexCount,
                                draw.instanceCount === undefined ? 1 : draw.instanceCount,
                                draw.firstIndex || 0,
                                draw.baseVertex || 0,
                                draw.firstInstance || 0
                            );
                        } else {
                            pass.draw(
                                typeof draw === "number" ? draw : draw.vertexCount,
                                typeof draw === "number" || draw.instanceCount === undefined ? 1 : draw.instanceCount,
                                typeof draw === "number" ? 0 : draw.firstVertex || 0,
                                typeof draw === "number" ? 0 : draw.firstInstance || 0
                            );
                        }

                        pass.end();
                        break;
                    }
                }
            }

            flush();
        }

        let fpsWindowStart = 0;
        let fpsWindowFrames = 0;
        let measuredFps = 0;

        const drawFrame = timestamp => {
            if (disposed) return;
            try {
                const size = resizeCanvas();
                if (size.changed && outputTextureNames.length) recreateOutputTextures();

                const shouldExecute = frameInterval === 0
                    ? playbackFrame === 0
                    : schedulerFrame % frameInterval === 0;
                schedulerFrame++;

                if (shouldExecute) {
                    updateUniforms(timestamp);
                    executeCommandBuffer();
                    playbackFrame = (playbackFrame + 1) >>> 0;

                    fpsWindowFrames++;
                    if (fpsWindowStart === 0) fpsWindowStart = timestamp;
                    const elapsed = timestamp - fpsWindowStart;
                    if (elapsed >= 500) {
                        measuredFps = Math.round(fpsWindowFrames * 1000 / elapsed);
                        fpsWindowFrames = 0;
                        fpsWindowStart = timestamp;
                    }
                }

                status.textContent = measuredFps + " FPS · " +
                    playbackFrame.toLocaleString() + " frames · " +
                    ((timestamp - shaderStartTime) / 1000).toFixed(1) + " s" +
                    (size.capped ? " · GPU resolution limit" : "");

                if (frameInterval === 0 && playbackFrame > 0) {
                    status.textContent = "Command buffer completed once.";
                    return;
                }
            } catch (error) {
                disposed = true;
                showError(error instanceof Error ? error.message : String(error));
                return;
            }
            frame = requestAnimationFrame(drawFrame);
        };

        device.addEventListener("uncapturederror", event => {
            showError(event.error && event.error.message
                ? event.error.message
                : "An uncaptured WebGPU error occurred.");
        });

        window.addEventListener("beforeunload", () => {
            disposed = true;
            cancelAnimationFrame(frame);
            canvas.removeEventListener("pointerdown", handlePointerDown);
            canvas.removeEventListener("pointermove", handlePointerMove);
            canvas.removeEventListener("pointerup", handlePointerUp);
            canvas.removeEventListener("pointercancel", handlePointerUp);
            canvas.removeEventListener("lostpointercapture", handleLostPointerCapture);
            for (const buffer of buffers.values()) buffer.destroy();
            for (const texture of textures.values()) texture.destroy();
            for (const bitmap of textureBitmaps.values()) bitmap.close();
            device.destroy();
        }, { once: true });

        status.textContent = "Preparing WebGPU program…";
        const prepared = await prepareProgram();
        if (!prepared) {
            device.destroy();
            return;
        }
        status.textContent = "0 FPS · 0 frames · 0.0 s";
        frame = requestAnimationFrame(drawFrame);
    } catch (error) {
        if (device) device.destroy();
        if (!errorElement.textContent) showError(error instanceof Error ? error.message : String(error));
    }
})();