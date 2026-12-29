import shaderGpuResourcesSource from "../runtime/shaderGpuResources.js?raw";
import shaderInputSource from "../runtime/shaderInput.js?raw";
import shaderCommandExecutorSource from "../runtime/shaderCommandExecutor.js?raw";
import shaderRuntimeSource from "../runtime/shaderRuntime.js?raw";
import { parseShaderOptions } from "./shaderOptions";

// WebOutput injects one inline classic script into a sandboxed srcdoc.
// Keep the runtime in ordinary JS files and concatenate their source here,
// rather than loading modules from the iframe at runtime.
const shaderRuntimeBundle = [
    shaderGpuResourcesSource,
    shaderInputSource,
    shaderCommandExecutorSource,
    shaderRuntimeSource
].join("\n\n");

export interface ShaderPreviewDocument {
    html: string;
    css: string;
    jsSource: string;
}

const previewHtml = `<!DOCTYPE html>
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
const previewCss = `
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

const serializeForHtmlScript = (value: unknown) =>
    JSON.stringify(value).replace(/</g, "\\u003c");

const createErrorScript = (message: string) => `
(() => {
    document.getElementById("shader-status").textContent = "Shader options are invalid.";
    document.getElementById("shader-controls").hidden = true;
    const errorElement = document.getElementById("shader-error");
    errorElement.textContent = ${serializeForHtmlScript(message)};
    errorElement.hidden = false;
})();
`;

export function createShaderPreviewDocument(
    source: string,
    optionsSource: string
): ShaderPreviewDocument {
    let program;
    try {
        program = parseShaderOptions(optionsSource);
    } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        return {
            html: previewHtml,
            css: previewCss,
            jsSource: createErrorScript(message)
        };
    }

    const config = serializeForHtmlScript({ editorSource: source, program });
    const configElement = `<script type="application/json" id="shader-config">${config}</script>`;
    const html = previewHtml.replace("</body>", configElement + "\n</body>");

    return {
        html,
        css: previewCss,
        jsSource: shaderRuntimeBundle
    };
}
