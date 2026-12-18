import { useEffect, useRef, useState } from "react";
import { parseShaderOptions } from "../utils/shaderOptions";

interface ShaderOutputProps {
    source: string;
    optionsSource: string;
    tabOpen: boolean;
}

const formatCompilationErrors = (messages: any[]) =>
    messages
        .filter(message => message.type === "error")
        .map(message => {
            const location = message.lineNum
                ? `Line ${message.lineNum}${message.linePos ? `:${message.linePos}` : ""}: `
                : "";
            return location + message.message;
        })
        .join("\n");

const ShaderOutput = ({ source, optionsSource, tabOpen }: ShaderOutputProps) => {
    const canvasRef = useRef<HTMLCanvasElement>(null);
    const [error, setError] = useState<string | null>(null);
    const [status, setStatus] = useState("Open the output tab to render this shader.");

    useEffect(() => {
        if (!tabOpen) return;

        let disposed = false;
        let device: any = null;
        let observer: ResizeObserver | null = null;
        let drawFrame = 0;

        const setFailure = (message: string) => {
            if (disposed) return;
            setError(message);
            setStatus("Shader could not be rendered.");
        };

        const render = async () => {
            setError(null);
            setStatus("Initializing WebGPU…");

            let options;
            try {
                options = parseShaderOptions(optionsSource);
            } catch (parseError) {
                setFailure(parseError instanceof Error ? parseError.message : String(parseError));
                return;
            }

            const gpu = (navigator as Navigator & { gpu?: any }).gpu;
            if (!gpu) {
                setFailure("WebGPU is not available in this browser. Use a browser with WebGPU enabled and open the site in a secure context (HTTPS or localhost).");
                return;
            }

            if (!source.trim()) {
                setFailure("The WGSL shader module is empty.");
                return;
            }

            const canvas = canvasRef.current;
            if (!canvas) return;

            try {
                const adapter = await gpu.requestAdapter();
                if (disposed) return;
                if (!adapter) {
                    setFailure("WebGPU could not obtain a GPU adapter.");
                    return;
                }

                device = await adapter.requestDevice();
                if (disposed) {
                    device.destroy();
                    return;
                }

                const context = (canvas.getContext as unknown as (type: string) => any)("webgpu");
                if (!context) {
                    setFailure("This browser does not provide a WebGPU canvas context.");
                    return;
                }

                const format = gpu.getPreferredCanvasFormat();
                context.configure({
                    device,
                    format,
                    alphaMode: "opaque"
                });

                device.addEventListener?.("uncapturederror", (event: any) => {
                    setFailure(event.error?.message ?? "An uncaptured WebGPU error occurred.");
                });

                device.lost.then((info: any) => {
                    if (!disposed && info.reason !== "destroyed") {
                        setFailure(`The WebGPU device was lost: ${info.message || info.reason || "unknown reason"}`);
                    }
                });

                setStatus("Compiling WGSL…");
                const shaderModule = device.createShaderModule({ code: source });
                const compilationInfo = await shaderModule.getCompilationInfo();
                if (disposed) return;

                const compilationErrors = formatCompilationErrors(compilationInfo.messages ?? []);
                if (compilationErrors) {
                    setFailure(compilationErrors);
                    return;
                }

                const pipeline = await device.createRenderPipelineAsync({
                    layout: "auto",
                    vertex: {
                        module: shaderModule,
                        entryPoint: "vs_main"
                    },
                    fragment: {
                        module: shaderModule,
                        entryPoint: "fs_main",
                        targets: [{ format }]
                    },
                    primitive: {
                        topology: options.draw_mode
                    }
                });
                if (disposed) return;

                const draw = () => {
                    if (disposed) return;
                    cancelAnimationFrame(drawFrame);
                    drawFrame = requestAnimationFrame(() => {
                        if (disposed) return;

                        const rect = canvas.getBoundingClientRect();
                        const pixelRatio = Math.min(window.devicePixelRatio || 1, 2);
                        const width = Math.max(1, Math.round(rect.width * pixelRatio));
                        const height = Math.max(1, Math.round(rect.height * pixelRatio));

                        if (canvas.width !== width || canvas.height !== height) {
                            canvas.width = width;
                            canvas.height = height;
                        }

                        try {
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
                            pass.draw(options.draw_count);
                            pass.end();
                            device.queue.submit([encoder.finish()]);
                            setStatus(`Rendered ${options.draw_count} vertices using ${options.draw_mode}.`);
                        } catch (drawError) {
                            setFailure(drawError instanceof Error ? drawError.message : String(drawError));
                        }
                    });
                };

                observer = new ResizeObserver(draw);
                observer.observe(canvas);
                window.addEventListener("resize", draw);
                draw();

                // The cleanup closure removes the listener before the device is destroyed.
                cleanupRender = () => window.removeEventListener("resize", draw);
            } catch (renderError) {
                setFailure(renderError instanceof Error ? renderError.message : String(renderError));
            }
        };

        let cleanupRender = () => {};
        void render();

        return () => {
            disposed = true;
            cancelAnimationFrame(drawFrame);
            observer?.disconnect();
            cleanupRender();
            device?.destroy();
        };
    }, [tabOpen, source, optionsSource]);

    return (
        <div className="wb-compiler-playground-shader-output bg-dark">
            <canvas ref={canvasRef} className="wb-compiler-playground-shader-canvas" aria-label="WebGPU shader output" />
            <div className="wb-compiler-playground-shader-status" aria-live="polite">
                <span>{status}</span>
            </div>
            {error && (
                <pre className="wb-compiler-playground-shader-error" role="alert">{error}</pre>
            )}
        </div>
    );
};

export default ShaderOutput;
