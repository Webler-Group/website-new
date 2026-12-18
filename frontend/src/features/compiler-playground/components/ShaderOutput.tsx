import { useMemo } from "react";
import WebOutput from "./WebOutput";
import { parseShaderOptions } from "../utils/shaderOptions";

interface ShaderOutputProps {
    source: string;
    optionsSource: string;
    tabOpen: boolean;
}

const escapeScriptValue = (value: string) =>
    JSON.stringify(value).replace(/</g, "\\u003c");

const createShaderDocument = (source: string, optionsSource: string) => {
    const html = `<!DOCTYPE html>
<html lang="en">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width, initial-scale=1.0"><title>WGSL Shader</title></head>
<body>
    <canvas id="shader-canvas" aria-label="WebGPU shader output"></canvas>
    <div id="shader-status" role="status">Initializing WebGPU…</div>
    <pre id="shader-error" role="alert" hidden></pre>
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
}`;

    let options;
    try {
        options = parseShaderOptions(optionsSource);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        const script = `
(() => {
    document.getElementById("shader-status").textContent = "Shader options are invalid.";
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
    const status = document.getElementById("shader-status");
    const errorElement = document.getElementById("shader-error");
    // requestAnimationFrame timestamps and performance.now() share the same time origin.
    const shaderStartTime = performance.now();

    function showError(message) {
        status.textContent = "Shader could not be rendered.";
        errorElement.textContent = String(message);
        errorElement.hidden = false;
    }

    function compilationErrors(messages) {
        return messages
            .filter(message => message.type === "error")
            .map(message => {
                const location = message.lineNum
                    ? "Line " + message.lineNum + (message.linePos ? ":" + message.linePos : "") + ": "
                    : "";
                return location + message.message;
            })
            .join("\\n");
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

        device = await adapter.requestDevice();
        let frame = 0;
        let playbackFrame = 0;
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

        const format = navigator.gpu.getPreferredCanvasFormat();
        context.configure({ device, format, alphaMode: "opaque" });

        status.textContent = "Compiling WGSL…";
        const shaderModule = device.createShaderModule({ code: shaderSource });
        const info = await shaderModule.getCompilationInfo();
        const errors = compilationErrors(info.messages || []);
        if (errors) {
            showError(errors);
            device.destroy();
            return;
        }

        // All shader stages can read this single uniform block at group 0, binding 0.
        const uniformBindGroupLayout = device.createBindGroupLayout({
            entries: [{
                binding: 0,
                visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT,
                buffer: { type: "uniform" }
            }]
        });
        const pipelineLayout = device.createPipelineLayout({
            bindGroupLayouts: [uniformBindGroupLayout]
        });

        device.pushErrorScope("validation");
        let pipeline;
        try {
            pipeline = await device.createRenderPipelineAsync({
                layout: pipelineLayout,
                vertex: { module: shaderModule, entryPoint: "vs_main" },
                fragment: {
                    module: shaderModule,
                    entryPoint: "fs_main",
                    targets: [{ format }]
                },
                primitive: { topology: options.draw_mode }
            });
        } finally {
            const validationError = await device.popErrorScope();
            if (validationError) throw new Error(validationError.message);
        }

        // WGSL layout: time at byte 0, resolution at 16, mouse at 32, and frame at 48.
        // The struct is rounded up to 64 bytes to satisfy uniform-buffer alignment.
        const uniformBuffer = device.createBuffer({
            size: 64,
            usage: GPUBufferUsage.UNIFORM | GPUBufferUsage.COPY_DST
        });
        const uniformBindGroup = device.createBindGroup({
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

        const draw = (timestamp) => {
            if (disposed) return;

            try {
                const rect = canvas.getBoundingClientRect();
                const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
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

                const encoder = device.createCommandEncoder();
                const pass = encoder.beginRenderPass({
                    colorAttachments: [{
                        view: context.getCurrentTexture().createView(),
                        clearValue: { r: 0.035, g: 0.045, b: 0.06, a: 1 },
                        loadOp: "clear",
                        storeOp: "store"
                    }]
                });
                pass.setPipeline(pipeline);
                pass.setBindGroup(0, uniformBindGroup);
                pass.draw(options.draw_count);
                pass.end();
                device.queue.submit([encoder.finish()]);
                playbackFrame = (playbackFrame + 1) >>> 0;
            } catch (error) {
                disposed = true;
                showError(error instanceof Error ? error.message : String(error));
                return;
            }

            frame = requestAnimationFrame(draw);
        };

        status.textContent = "Rendering animated shader…";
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

const ShaderOutput = ({ source, optionsSource, tabOpen }: ShaderOutputProps) => {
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
        />
    );
};

export default ShaderOutput;
