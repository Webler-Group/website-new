import { useMemo } from "react";
import WebOutput from "./WebOutput";
import { createShaderPreviewDocument } from "../utils/shaderPreviewDocument";

interface ShaderOutputProps {
    source: string;
    optionsSource: string;
    tabOpen: boolean;
    onLocationClick: (line: number) => void;
}

const ShaderOutput = ({ source, optionsSource, tabOpen, onLocationClick }: ShaderOutputProps) => {
    const document = useMemo(
        () => createShaderPreviewDocument(source, optionsSource),
        [source, optionsSource]
    );

    return (
        <WebOutput
            source={document.html}
            cssSource={document.css}
            jsSource={document.jsSource}
            tabOpen={tabOpen}
            mapJsLocations={false}
            onLocationClick={onLocationClick}
        />
    );
};

export default ShaderOutput;
