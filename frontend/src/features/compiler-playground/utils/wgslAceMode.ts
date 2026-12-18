import ace from "ace-builds";

type AceModuleFactory = (
    require: (moduleName: string) => any,
    exports: any,
    module: any
) => void;

const defineAceModule = (ace as unknown as {
    define: (id: string, dependencies: string[], factory: AceModuleFactory) => void;
}).define;

// Ace's distributed builds do not currently include a WGSL mode. Register a small
// project-local mode using Ace's own tokenizer/highlighter infrastructure.
defineAceModule(
    "ace/mode/wgsl_highlight_rules",
    ["require", "exports", "module"],
    (require, exports) => {
        const oop = require("ace/lib/oop");
        const TextHighlightRules = require("ace/mode/text_highlight_rules").TextHighlightRules;

        const WgslHighlightRules = function (this: any) {
            this.$rules = {
                start: [
                    { token: "comment", regex: "\\/\\/.*$" },
                    { token: "comment", regex: "\\/\\*", next: "comment" },

                    { token: "entity.other.attribute-name", regex: "@[A-Za-z_][A-Za-z0-9_]*" },

                    {
                        token: "keyword",
                        regex: "\\b(?:alias|break|case|const|const_assert|continue|continuing|default|diagnostic|discard|else|enable|fallthrough|for|fn|if|let|loop|override|requires|return|struct|switch|var|while)\\b",
                    },
                    {
                        token: "storage.type",
                        regex: "\\b(?:function|handle|private|push_constant|storage|uniform|workgroup|read|read_write|write)\\b",
                    },
                    {
                        token: "support.type",
                        regex: "\\b(?:array|atomic|bool|f16|f32|i32|u32|vec[234](?:[fhiu])?|mat[234]x[234](?:[fh])?|ptr|sampler(?:_comparison)?|texture_[A-Za-z0-9_]+)\\b",
                    },
                    {
                        token: "support.function",
                        regex: "\\b(?:abs|acos|all|any|asin|atan|atan2|ceil|clamp|cos|countLeadingZeros|countOneBits|countTrailingZeros|cross|degrees|determinant|distance|dot|dpdx|dpdxCoarse|dpdxFine|dpdy|dpdyCoarse|dpdyFine|exp|exp2|faceForward|firstLeadingBit|firstTrailingBit|floor|fma|fract|frexp|insertBits|inverseSqrt|ldexp|length|log|log2|max|min|mix|modf|normalize|pow|quantizeToF16|radians|reflect|refract|reverseBits|round|saturate|select|sign|sin|smoothstep|sqrt|step|tan|transpose|trunc|textureDimensions|textureLoad|textureSample|textureSampleBias|textureSampleCompare|textureSampleCompareLevel|textureSampleGrad|textureSampleLevel|textureStore|workgroupBarrier|storageBarrier)\\b",
                    },
                    {
                        token: "variable.language",
                        regex: "\\b(?:vertex_index|instance_index|position|front_facing|frag_depth|sample_index|sample_mask|local_invocation_id|local_invocation_index|global_invocation_id|workgroup_id|num_workgroups|subgroup_invocation_id|subgroup_size)\\b",
                    },
                    { token: "constant.language", regex: "\\b(?:true|false)\\b" },
                    {
                        token: "constant.numeric",
                        regex: "\\b(?:0[xX][0-9A-Fa-f]+|(?:[0-9]+(?:\\.[0-9]*)?|\\.[0-9]+)(?:[eE][+-]?[0-9]+)?)(?:[fhiu])?\\b",
                    },
                    { token: "entity.name.function", regex: "[A-Za-z_][A-Za-z0-9_]*(?=\\s*\\()" },
                    { token: "paren.lparen", regex: "[({\\[]" },
                    { token: "paren.rparen", regex: "[)}\\]]" },
                    { token: "punctuation.operator", regex: "[,;.]" },
                    {
                        token: "keyword.operator",
                        regex: "(?:<<=?|>>=?|&&|\\|\\||==|!=|<=|>=|\\+=|-=|\\*=|/=|%=|&=|\\|=|\\^=|\\+\\+|--|->|[+\\-*\\/%=<>!&|^~?:])",
                    },
                    { token: "text", regex: "\\s+" },
                    { token: "identifier", regex: "[A-Za-z_][A-Za-z0-9_]*" },
                ],
                comment: [
                    { token: "comment", regex: ".*?\\*\\/", next: "start" },
                    { token: "comment", regex: ".+" },
                ],
            };

            this.normalizeRules();
        };

        oop.inherits(WgslHighlightRules, TextHighlightRules);
        exports.WgslHighlightRules = WgslHighlightRules;
    }
);

defineAceModule(
    "ace/mode/wgsl",
    ["require", "exports", "module"],
    (require, exports) => {
        const oop = require("ace/lib/oop");
        const TextMode = require("ace/mode/text").Mode;
        const WgslHighlightRules = require("ace/mode/wgsl_highlight_rules").WgslHighlightRules;

        const Mode = function (this: any) {
            this.HighlightRules = WgslHighlightRules;
            this.lineCommentStart = "//";
            this.blockComment = { start: "/*", end: "*/" };
            this.$id = "ace/mode/wgsl";
        };

        oop.inherits(Mode, TextMode);
        exports.Mode = Mode;
    }
);
