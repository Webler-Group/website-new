import { useMemo } from "react";
import WebOutput from "./WebOutput";
import { createShaderExecutionPlan, parseShaderOptions } from "../utils/shaderOptions";

interface ShaderOutputProps {
    source: string;
    optionsSource: string;
    tabOpen: boolean;
    onLocationClick: (line: number) => void;
}

const escapeScriptValue = (value: string) =>
    JSON.stringify(value).replace(/</g, "\\u003c");

const createShaderDocument = (source: string, optionsSource: string) => {
    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>WGSL Shader</title></head>
<body>
    <canvas id="shader-canvas" aria-label="WebGPU shader output"></canvas>
    <div id="shader-controls">
        <label for="shader-resolution-scale">Resolution</label>
        <select id="shader-resolution-scale" aria-label="Resolution scale">
            <option value="2">2x</option>
            <option value="1">1x</option>
            <option value="0.5">1/2x</option>
            <option value="0.25">1/4x</option>
            <option value="0.125">1/8x</option>
        </select>
    </div>
    <div id="shader-status" role="status">Initializing WebGPU…</div>
    <div id="shader-error" role="alert" hidden></div>
</body>
</html>`;

    const css = `
html, body {
    width: 100%;
    height: 100%;
    margin: 0;
    overflow: hidden;
    background: #090d13;
}
#shader-canvas {
    display: block;
    width: 100%;
    height: 100%;
}
#shader-controls {
    position: fixed;
    top: 12px;
    right: 12px;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: 5px;
    color: #d7e1ed;
    background: rgb(0 0 0 / 65%);
    font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
}
#shader-resolution-scale {
    padding: 3px 6px;
    border: 1px solid #526174;
    border-radius: 4px;
    color: #e2e8f0;
    background: #182332;
    font: inherit;
}
#shader-status {
    position: fixed;
    right: 12px;
    bottom: 10px;
    max-width: calc(100% - 24px);
    padding: 5px 9px;
    border-radius: 5px;
    color: #d7e1ed;
    background: rgb(0 0 0 / 55%);
    font: 12px/1.4 ui-monospace, SFMono-Regular, Menlo, monospace;
    pointer-events: none;
}
#shader-error {
    position: fixed;
    top: 12px;
    left: 12px;
    right: 12px;
    max-height: 45%;
    overflow: auto;
    margin: 0;
    padding: 10px 12px;
    border: 1px solid rgb(248 113 113 / 45%);
    border-radius: 6px;
    color: #fecaca;
    background: rgb(65 20 24 / 92%);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    font: 12px/1.5 ui-monospace, SFMono-Regular, Menlo, monospace;
}
#shader-error .shader-error-location {
    margin-right: 8px;
    padding: 0;
    border: 0;
    color: #93c5fd;
    background: transparent;
    font: inherit;
    text-decoration: underline;
    cursor: pointer;
}`;

    let options;
    try {
        options = createShaderExecutionPlan(parseShaderOptions(optionsSource));
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const script = `
(() => {
    document.getElementById("shader-status").textContent = "Shader options are invalid.";
    document.getElementById("shader-controls").hidden = true;
    const errorElement = document.getElementById("shader-error");
    errorElement.textContent = ${escapeScriptValue(message)};
    errorElement.hidden = false;
})();
`;
        return { html, css, js: script };
    }

    const script = `
(async () => {
    const shaderSource = ${escapeScriptValue(source)};
    const options = ${JSON.stringify(options)};
    const canvas = document.getElementById("shader-canvas");
    canvas.style.width = options.canvasSize;
    canvas.style.height = options.canvasSize;
    const resolutionScaleSelect = document.getElementById("shader-resolution-scale");
    let resolutionScale = options.resolutionScale;
    resolutionScaleSelect.value = String(resolutionScale);
    resolutionScaleSelect.addEventListener("change", () => {
        const selectedScale = Number(resolutionScaleSelect.value);
        if ([2, 1, 0.5, 0.25, 0.125].includes(selectedScale)) {
            resolutionScale = selectedScale;
        }
    });
    const status = document.getElementById("shader-status");
    const errorElement = document.getElementById("shader-error");
    // requestAnimationFrame timestamps and performance.now() share the same time origin.
    const shaderStartTime = performance.now();

    function showError(message) {
        status.textContent = "Shader stopped.";
        errorElement.replaceChildren();
        const row = document.createElement("div");
        row.textContent = String(message);
        errorElement.appendChild(row);
        errorElement.hidden = false;
    }

    function showCompilationErrors(messages) {
        const errors = messages.filter(message => message.type === "error");
        if (errors.length === 0) return false;

        status.textContent = "WGSL compilation failed.";
        errorElement.replaceChildren();

        for (const diagnostic of errors) {
            const row = document.createElement("div");
            if (Number.isInteger(diagnostic.lineNum) && diagnostic.lineNum > 0) {
                const link = document.createElement("button");
                link.type = "button";
                link.className = "shader-error-location";
                link.textContent = "WGSL:" + diagnostic.lineNum +
                    (diagnostic.linePos ? ":" + diagnostic.linePos : "");
                link.title = "Go to line " + diagnostic.lineNum + " in the WGSL editor";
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

    if (!shaderSource.trim()) {
        showError("The WGSL shader module is empty.");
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

        const format = options.canvasFormat === "$preferred"
            ? navigator.gpu.getPreferredCanvasFormat()
            : options.canvasFormat;
        context.configure({ device, format, alphaMode: "opaque" });

        status.textContent = "Compiling WGSL…";
        const shaderModule = device.createShaderModule({
            label: options.shaderModuleLabel,
            code: shaderSource
        });
        const info = await shaderModule.getCompilationInfo();
        if (showCompilationErrors(info.messages || [])) {
            device.destroy();
            return;
        }

        // All shader stages can read this single uniform block at group 0, binding 0.
        const uniformBindGroupLayout = device.createBindGroupLayout({
            label: options.bindGroupLabel + " Layout",
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                buffer: { type: "uniform" }
            }]
        });
        const pipelineLayout = device.createPipelineLayout({
            label: options.pipelineLabel + " Layout",
            bindGroupLayouts: [uniformBindGroupLayout]
        });

        device.pushErrorScope("validation");
        let pipeline;
        try {
            pipeline = await device.createRenderPipelineAsync({
                label: options.pipelineLabel,
                layout: pipelineLayout,
                vertex: { module: shaderModule, entryPoint: options.vertexEntry },
                fragment: {
                    module: shaderModule,
                    entryPoint: options.fragmentEntry,
                    targets: [{ format }]
                },
                primitive: { topology: options.topology }
            });
        } finally {
            const validationError = await device.popErrorScope();
            if (validationError) throw new Error(validationError.message);
        }

        // WGSL layout: time at byte 0, resolution at 16, mouse at 32, and frame at 48.
        // The struct is rounded up to 64 bytes to satisfy uniform-buffer alignment.
        const uniformBuffer = device.createBuffer({
            label: options.uniformBufferLabel,
            size: 64,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        const uniformBindGroup = device.createBindGroup({
            label: options.bindGroupLabel,
            layout: uniformBindGroupLayout,
            entries: [{ binding: 0, resource: { buffer: uniformBuffer } }]
        });
        const uniformData = new ArrayBuffer(64);
        const uniformFloats = new Float32Array(uniformData);
        const uniformUint32 = new Uint32Array(uniformData);

        const mouse = {
            isDown: false,
            pointerId: null,
            x: -1,
            y: -1,
            clickX: -1,
            clickY: -1
        };

        // Mouse coordinates use canvas drawing-buffer pixels, matching resolution and @builtin(position).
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
            try {
                canvas.setPointerCapture(event.pointerId);
            } catch {
                // Pointer capture may be unavailable if the pointer has already left the canvas.
            }
        }

        function handlePointerMove(event) {
            if (!mouse.isDown || event.pointerId !== mouse.pointerId) return;
            updateMousePosition(event);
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

        let fpsWindowStart = 0;
        let fpsWindowFrames = 0;
        let measuredFps = 0;

        const draw = (timestamp) => {
            if (disposed) return;

            try {
                const rect = canvas.getBoundingClientRect();
                if (options.frameInterval === 0 && playbackFrame > 0) {
                    status.textContent = "Command buffer completed once.";
                    return;
                }
                if (options.frameInterval > 1 && schedulerFrame++ % options.frameInterval !== 0) {
                    frame = requestAnimationFrame(draw);
                    return;
                }
                // Apply the selected scale on top of the display's native device-pixel ratio.
                const devicePixelRatio = window.devicePixelRatio || 1;
                const requestedPixelRatio = devicePixelRatio * resolutionScale;

                // Keep the drawing buffer within the GPU's maximum 2D texture dimension.
                const maxTextureDimension = device.limits.maxTextureDimension2D;
                const maxPixelRatio = maxTextureDimension / Math.max(rect.width, rect.height, 1);
                const pixelRatio = Math.min(requestedPixelRatio, maxPixelRatio);
                const resolutionCapped = pixelRatio < requestedPixelRatio;
                const width = Math.max(1, Math.round(rect.width * pixelRatio));
                const height = Math.max(1, Math.round(rect.height * pixelRatio));
                if (canvas.width !== width || canvas.height !== height) {
                    canvas.width = width;
                    canvas.height = height;
                }

                // Populate the shared WGSL uniform struct in its explicitly aligned byte layout.
                uniformFloats[0] = (timestamp - shaderStartTime) / 1000;
                uniformFloats[4] = canvas.width;
                uniformFloats[5] = canvas.height;
                uniformFloats[6] = canvas.width / canvas.height;
                uniformFloats[8] = mouse.isDown ? mouse.x : -1;
                uniformFloats[9] = mouse.isDown ? mouse.y : -1;
                uniformFloats[10] = mouse.clickX;
                uniformFloats[11] = mouse.clickY;
                uniformUint32[12] = playbackFrame;
                device.queue.writeBuffer(uniformBuffer, 0, uniformData);

                const encoder = device.createCommandEncoder({
                    label: "WGSL Preview Command Encoder"
                });
                const pass = encoder.beginRenderPass({
                    label: options.renderCommandLabel,
                    colorAttachments: [{
                        view: context.getCurrentTexture().createView({
                            label: options.canvasLabel + " Texture View"
                        }),
                        clearValue: {
                            r: options.clearValue[0],
                            g: options.clearValue[1],
                            b: options.clearValue[2],
                            a: options.clearValue[3]
                        },
                        loadOp: options.loadOp,
                        storeOp: options.storeOp
                    }]
                });
                pass.setPipeline(pipeline);
                pass.setBindGroup(0, uniformBindGroup);
                pass.draw(
                    options.draw.vertexCount,
                    options.draw.instanceCount,
                    options.draw.firstVertex,
                    options.draw.firstInstance
                );
                pass.end();
                device.queue.submit([encoder.finish({
                    label: "WGSL Preview Command Buffer"
                })]);
                playbackFrame = (playbackFrame + 1) >>> 0;

                fpsWindowFrames++;
                if (fpsWindowStart === 0) fpsWindowStart = timestamp;
                const fpsWindowElapsed = timestamp - fpsWindowStart;
                if (fpsWindowElapsed >= 500) {
                    measuredFps = Math.round(fpsWindowFrames * 1000 / fpsWindowElapsed);
                    fpsWindowFrames = 0;
                    fpsWindowStart = timestamp;
                }
                const elapsedSeconds = (timestamp - shaderStartTime) / 1000;
                status.textContent = measuredFps + " FPS · " +
                    playbackFrame.toLocaleString() + " frames · " +
                    elapsedSeconds.toFixed(1) + " s" +
                    (resolutionCapped ? " · GPU resolution limit" : "");
            } catch (error) {
                disposed = true;
                showError(error instanceof Error ? error.message : String(error));
                return;
            }

            if (options.frameInterval !== 0 || playbackFrame === 0) frame = requestAnimationFrame(draw);
        };

        status.textContent = "0 FPS · 0 frames · 0.0 s";
        window.addEventListener("beforeunload", () => {
            disposed = true;
            cancelAnimationFrame(frame);
            canvas.removeEventListener("pointerdown", handlePointerDown);
            canvas.removeEventListener("pointermove", handlePointerMove);
            canvas.removeEventListener("pointerup", handlePointerUp);
            canvas.removeEventListener("pointercancel", handlePointerUp);
            canvas.removeEventListener("lostpointercapture", handleLostPointerCapture);
            uniformBuffer.destroy();
            device.destroy();
        }, { once: true });
        device.addEventListener("uncapturederror", event => {
            showError(event.error && event.error.message ? event.error.message : "An uncaptured WebGPU error occurred.");
        });

        frame = requestAnimationFrame(draw);
    } catch (error) {
        if (device) device.destroy();
        showError(error instanceof Error ? error.message : String(error));
    }
})();
`;

    return { html, css, js: script };
};

const ShaderOutput = ({ source, optionsSource, tabOpen, onLocationClick }: ShaderOutputProps) => {
    const document = useMemo(
        () => createShaderDocument(source, optionsSource),
        [source, optionsSource]
    );

    // WebOutput owns the sandboxed iframe, console instrumentation and tab lifecycle.
    // The shader script therefore runs in the same isolated preview environment as web code.
    return (
        <WebOutput
            source={document.html}
            cssSource={document.css}
            jsSource={document.js}
            tabOpen={tabOpen}
            onLocationClick={onLocationClick}
        />
    );
};

export default ShaderOutput;
