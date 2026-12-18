export type ShaderDrawMode = "point-list" | "line-list" | "line-strip" | "triangle-list" | "triangle-strip";

export interface ShaderOptions {
    draw_count: number;
    draw_mode: ShaderDrawMode;
}

export const DEFAULT_SHADER_OPTIONS: ShaderOptions = {
    draw_count: 4,
    draw_mode: "triangle-strip"
};

const DRAW_MODES: readonly ShaderDrawMode[] = [
    "point-list",
    "line-list",
    "line-strip",
    "triangle-list",
    "triangle-strip"
];

type Token =
    | { type: "punctuation"; value: string }
    | { type: "string"; value: string }
    | { type: "number"; value: number }
    | { type: "identifier"; value: string };

/**
 * Tokenizes the small JavaScript object-literal subset used by the shader options editor.
 * It deliberately does not evaluate JavaScript, so options cannot execute arbitrary code.
 */
function tokenize(source: string): Token[] {
    const tokens: Token[] = [];
    let index = 0;

    while (index < source.length) {
        const char = source[index];

        if (/\s/.test(char)) {
            index++;
            continue;
        }

        if (source.startsWith("//", index)) {
            const newline = source.indexOf("\n", index + 2);
            index = newline === -1 ? source.length : newline + 1;
            continue;
        }

        if (source.startsWith("/*", index)) {
            const end = source.indexOf("*/", index + 2);
            if (end === -1) throw new Error("Unterminated block comment in options.");
            index = end + 2;
            continue;
        }

        if ("{}:(),;".includes(char)) {
            tokens.push({ type: "punctuation", value: char });
            index++;
            continue;
        }

        if (char === "'" || char === '"') {
            const quote = char;
            index++;
            let value = "";
            let closed = false;

            while (index < source.length) {
                const current = source[index++];
                if (current === quote) {
                    closed = true;
                    break;
                }
                if (current !== "\\") {
                    value += current;
                    continue;
                }

                if (index >= source.length) throw new Error("Unterminated escape sequence in options.");
                const escaped = source[index++];
                const escapes: Record<string, string> = {
                    n: "\n",
                    r: "\r",
                    t: "\t",
                    b: "\b",
                    f: "\f",
                    v: "\v",
                    "0": "\0"
                };
                value += escapes[escaped] ?? escaped;
            }

            if (!closed) throw new Error("Unterminated string in options.");
            tokens.push({ type: "string", value });
            continue;
        }

        const numberMatch = /^-?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(index));
        if (numberMatch) {
            tokens.push({ type: "number", value: Number(numberMatch[0]) });
            index += numberMatch[0].length;
            continue;
        }

        const identifierMatch = /^[A-Za-z_$][\w$]*/.exec(source.slice(index));
        if (identifierMatch) {
            tokens.push({ type: "identifier", value: identifierMatch[0] });
            index += identifierMatch[0].length;
            continue;
        }

        throw new Error(`Unexpected character "${char}" in options.`);
    }

    return tokens;
}

/**
 * Parses the supported object-literal subset, accepting unquoted keys, single/double quoted
 * strings, trailing commas and JavaScript comments. Functions and expressions are not allowed.
 */
export function parseShaderOptions(source: string): ShaderOptions {
    const tokens = tokenize(source);
    let cursor = 0;

    const peek = () => tokens[cursor];
    const consume = () => tokens[cursor++];

    const isPunctuation = (value: string) =>
        peek()?.type === "punctuation" && peek()?.value === value;

    if (isPunctuation("(")) consume();
    if (!isPunctuation("{")) {
        throw new Error("Options must be a JavaScript object literal, for example { draw_count: 4, draw_mode: 'triangle-strip' }.");
    }
    consume();

    const values: Record<string, string | number | boolean | null> = Object.create(null);

    while (!isPunctuation("}")) {
        const keyToken = consume();
        if (!keyToken || (keyToken.type !== "identifier" && keyToken.type !== "string")) {
            throw new Error("Expected an option name.");
        }
        const key = keyToken.value;

        if (Object.prototype.hasOwnProperty.call(values, key)) {
            throw new Error(`Duplicate option "${key}".`);
        }
        if (!isPunctuation(":")) throw new Error(`Expected ":" after option "${key}".`);
        consume();

        const valueToken = consume();
        if (!valueToken) throw new Error(`Missing value for option "${key}".`);

        let value: string | number | boolean | null;
        if (valueToken.type === "string" || valueToken.type === "number") {
            value = valueToken.value;
        } else if (valueToken.type === "identifier" && valueToken.value === "true") {
            value = true;
        } else if (valueToken.type === "identifier" && valueToken.value === "false") {
            value = false;
        } else if (valueToken.type === "identifier" && valueToken.value === "null") {
            value = null;
        } else {
            throw new Error(`Unsupported value for option "${key}". Use a number or a quoted string.`);
        }
        values[key] = value;

        if (isPunctuation(",")) {
            consume();
            if (isPunctuation("}")) break;
        } else if (!isPunctuation("}")) {
            throw new Error('Expected "," or "}" after an option value.');
        }
    }

    if (!isPunctuation("}")) throw new Error('Expected "}" at the end of the options object.');
    consume();
    if (isPunctuation(")")) consume();
    if (isPunctuation(";")) consume();
    if (cursor !== tokens.length) throw new Error("Unexpected content after the options object.");

    for (const key of Object.keys(values)) {
        if (key !== "draw_count" && key !== "draw_mode") {
            throw new Error(`Unknown shader option "${key}".`);
        }
    }

    const drawCount = Object.prototype.hasOwnProperty.call(values, "draw_count")
        ? values.draw_count
        : DEFAULT_SHADER_OPTIONS.draw_count;
    if (typeof drawCount !== "number" || !Number.isSafeInteger(drawCount) || drawCount < 0 || drawCount > 1_000_000) {
        throw new Error("draw_count must be an integer between 0 and 1,000,000.");
    }

    const drawMode = Object.prototype.hasOwnProperty.call(values, "draw_mode")
        ? values.draw_mode
        : DEFAULT_SHADER_OPTIONS.draw_mode;
    if (typeof drawMode !== "string" || !DRAW_MODES.includes(drawMode as ShaderDrawMode)) {
        throw new Error(`draw_mode must be one of: ${DRAW_MODES.join(", ")}.`);
    }

    return {
        draw_count: drawCount,
        draw_mode: drawMode as ShaderDrawMode
    };
}
