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
        for (const entry of Object.values(entries)) {
            if (entry.kind !== "renderPipeline") continue;

            if (entry.config.depthStencil) {
                throw new Error("Depth/stencil pipeline state is not supported by the current preview executor.");
            }
            if ((entry.config.multisample && entry.config.multisample.count || 1) !== 1) {
                throw new Error("Multisampled render pipelines are not supported by the current preview executor.");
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

        function resolvePresentationFormat(preferredFormat) {
            if (canvasConfig.format && canvasConfig.format !== "$preferred") {
                return canvasConfig.format;
            }

            // Prefer the first explicit target for the presentation surface.
            for (const command of commands) {
                if (command.kind !== "renderPass") continue;
                const pipeline = entries[command.config.pipeline];
                if (pipeline?.kind !== "renderPipeline" || !pipeline.config.fragment?.targets) continue;

                for (const [index, attachment] of command.config.attachments.entries()) {
                    if (entries[attachment.view]?.kind !== "canvas") continue;
                    const targetFormat = pipeline.config.fragment.targets[index]?.format;
                    if (targetFormat && targetFormat !== "$presentation") return targetFormat;
                }
            }

            return preferredFormat;
        }

        context.configure({
            device,
            format: presentationFormat,
            alphaMode: "opaque",
            usage: shaderFlagsForUsage(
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

        const gpuResources = createShaderGpuResources({
            device,
            canvas,
            context,
            entries,
            commands,
            editorSource,
            presentationFormat,
            showCompilationErrors
        });
        const { prepareProgram, recreateOutputTextures, outputTextureNames } = gpuResources;

        const shaderInput = createShaderInput({
            canvas,
            shaderStartTime,
            getPlaybackFrame: () => playbackFrame
        });
        const { uniformData, updateUniforms } = shaderInput;

        const commandExecutor = createShaderCommandExecutor({
            device,
            commands,
            resources: gpuResources,
            uniformData
        });
        const { executeCommandBuffer } = commandExecutor;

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
            shaderInput.destroy();
            gpuResources.destroy();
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