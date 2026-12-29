# WGSL playground options

The WGSL playground options are a JSON description of a WebGPU program. The shape intentionally resembles WebGPU descriptors and command recording, while allowing the renderer to derive fields that are unambiguous from the surrounding configuration.

## Names and inferred entry kinds

Top-level object keys are user-facing labels and reference names. Do not add `type`, `id`, or `label` properties to ordinary entries:

- An object with `vertex` is inferred as a render pipeline.
- An object with `compute` is inferred as a compute pipeline.
- An object with `code` is inferred as a shader module.
- An object with numeric `size` is inferred as a buffer. A buffer whose usage includes `UNIFORM` is internally identified as a uniform block.
- An object with texture descriptor properties such as `format` or `source` is inferred as a texture.
- The reserved `canvas` entry describes the preview surface.
- An array of entry-name strings is inferred as a bind group.
- An object with sampler properties is inferred as a sampler.

The parser creates runtime-only `id`, `label`, and `kind` metadata from each key and its properties. These fields are not added to the user's JSON and must not be serialized back into it. GPU descriptor labels are derived from the corresponding key.

## Command order and bind groups

The `commands` object is an ordered mapping. Its property order is the order in which commands are recorded. `rate` is reserved command-buffer scheduling metadata; the current preview accepts `0`, meaning normal animation-frame cadence.

Recognized command shapes are inferred from their properties:

- `pipeline` + `workgroups`: compute pass.
- `pipeline` + `draw` + `attachments`: render pass.
- `data` + `dst`: buffer write.
- `src` + `dst`: buffer copy.

A bind group is a one-dimensional array of resource-name references. The order of bind-group references in a command's `bind` array determines the bind-group index. The order of resource references inside a bind group determines the binding index. Those positions must match the corresponding WGSL `@group` and `@binding` declarations.

## Automatically derived properties

Omit a property when the renderer can derive it without ambiguity. Examples include:

- Resource, command, pipeline, and shader-module labels.
- Runtime-only IDs and inferred entry kinds.
- The canvas format when set to `"preferred"`.
- The render primitive topology when omitted (defaults to `"triangle-list"`).
- Attachment `loadOp`, `storeOp`, and `clearValue` when omitted (defaults to `"clear"`, `"store"`, and opaque black).
- Canvas CSS size and resolution scale when omitted (defaults to `"100%"` and `1`).
- Texture and buffer usage flags when enough information is available from their consumers and producers.

An automatically derived value is an implementation detail, not authored configuration: it should be documented, shown as derived in any future inspector, and excluded when the JSON is saved.

## Runtime references

Strings beginning with `$` represent runtime values rather than literal strings. The schema accepts references such as `"$info"` and `"$input"`. Their resolution depends on the command context.

For the initial preview path, `"$info"` is the renderer-provided built-in uniform data written to the 64-byte preview uniform buffer. This initial implementation retains the existing preview layout (`time`, `resolution`, `mouse`, `frame`); arbitrary reflected uniform layouts are a later step.

## Initial execution support

The schema and reference validation cover render passes, compute passes, buffer writes, and buffer copies. The current preview runner executes the initial single-canvas render configuration with the built-in uniform write. General compute execution, resource allocation, texture uploads, vertex/index buffers, multiple render passes, and arbitrary bind-group construction are incremental renderer work and are not silently treated as implemented merely because the JSON validates.

## Example

```json
{
  "commands": {
    "rate": 0,
    "fill uniforms": {
      "data": "$info",
      "dst": "u"
    },
    "rendering": {
      "pipeline": "render0",
      "bind": ["uniform bindings"],
      "buffers": [],
      "draw": 3,
      "attachments": [
        {
          "view": "canvas",
          "clearValue": [0.03, 0.04, 0.06, 1],
          "loadOp": "clear",
          "storeOp": "store"
        }
      ]
    }
  },
  "render0": {
    "vertex": {
      "module": "editor shader",
      "entry": "vs_main"
    },
    "fragment": {
      "module": "editor shader",
      "entry": "fs_main",
      "targets": [{ "format": "presentation" }]
    },
    "primitive": {
      "topology": "triangle-list"
    }
  },
  "editor shader": {
    "code": "editor 1"
  },
  "u": {
    "size": 64,
    "usage": ["UNIFORM", "COPY_DST"]
  },
  "uniform bindings": ["u"],
  "canvas": {
    "size": "100%",
    "resolution_scale": 1,
    "format": "preferred"
  }
}
```
