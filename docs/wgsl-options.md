# WGSL playground options

The options document is a label-keyed description of a WebGPU program. Top-level labels identify resources, pipelines, shader modules, bind groups, and command buffers. Zod schemas classify and validate each descriptor; the parser derives internal IDs, labels, and kinds as runtime metadata. Those derived fields are not written into the JSON. Descriptor objects are strict: unknown properties are rejected.

## Command buffers

A command buffer is an object containing one or more named command descriptors. Its top-level key is an ordinary user label, not a reserved `commands` key. Exactly one command buffer must be present, and its commands execute in JSON property order. The optional `frame_interval` property is reserved for scheduling and defaults to `1`; it cannot be used as a command label.

`frame_interval` controls scheduling:

- `0`: execute once after program preparation, on the first animation callback.
- `1`: execute every animation frame.
- `N`: execute every Nth animation frame.

This is an interval measured in frames, not a frequency in hertz. A command buffer must contain at least one named command.

Command kinds are inferred from their descriptor properties:

- `pipeline` + `workgroups`: compute pass.
- `pipeline` + `draw` + `attachments`: render pass.
- `data` + `dst`: queue buffer write.
- `src` + `dst`: buffer copy command.

Queue writes and copies are command-buffer commands too; they do not need a separate top-level command collection.

## Resources and pipelines

- A numeric `size` identifies a buffer. Uniform buffers are not a separate resource kind; set the WebGPU `UNIFORM` usage flag when required.
- A texture descriptor must define `size` or `source`; specifying only `format` is not enough to identify a texture.
- The top-level key `canvas` is reserved for the preview surface. Its descriptor represents both the preview surface and its renderable texture; canvas descriptors cannot use another key.
- A sampler descriptor must define at least one sampler property.
- Objects with `vertex` or `compute` identify render or compute pipelines.
- `topology` belongs directly to a render-pipeline descriptor.
- Objects with `code` identify shader modules. `$editor0` references the first editor source; future editors will be exposed as `$editor1`, etc.
- Bind groups contain a `bindings` array. The order of `bindings` defines binding indexes; the order of bind-group references in a pass defines group indexes. The pipeline for a bind group is determined by the command that uses it; no separate `layout` property or WGSL reflection is required.
- The Zod parser validates references needed by the options runtime: pipeline stages must reference shader modules, bind groups must reference supported resource kinds, and commands must reference entries of the expected kinds. It does not duplicate WebGPU validation of usage flags, buffer ranges, pipeline state, attachment compatibility, bind-group layouts, or draw ranges. Parsed output adds runtime-only IDs, labels, and entry kinds; it does not add derived WebGPU settings.

## Runtime references

Runtime values are prefixed with `$`:

- `$editor0`: WGSL source in the first editor.
- `$uniforms`: built-in preview data written by a normal buffer-write command. It contains elapsed time, resolution, and mouse state in the established 64-byte host layout. The trailing frame counter is available at its established offset; shader structs may omit it if they do not use it, while preserving the preceding field offsets.
- `$preferred`: `navigator.gpu.getPreferredCanvasFormat()`.
- `$presentation`: the resolved canvas presentation format for a fragment target.

Other not-yet-reserved runtime names are intended to become user input controls (initially sliders). They are not assigned semantics yet.

## Derived values

The Zod transform derives IDs, labels, and entry kinds from keys and descriptor shapes. The runtime applies presentation defaults directly from the parsed program: canvas CSS size `100%`, resolution scale `1`, and format `$preferred`. A render pipeline defaults to `triangle-list`; render attachments default to `loadOp: "clear"`, `storeOp: "store"`, and opaque-black clear color. These defaults are runtime-only and are not added to the user's options.

## Execution model

The browser consumes the Zod-transformed program directly: its entries remain keyed by their JSON labels, and its single command buffer preserves JSON command order.

Preparation creates declared buffers, textures, samplers, shader modules, pipelines, and bind groups. A bind group's pipeline layout is obtained from the pipeline used by its first command; its group index is inferred from its position in that command's `bind` array. The order of resources in a bind group's `bindings` array defines binding indexes. WebGPU validates GPU state when objects are created and commands are encoded or submitted; those errors are surfaced by the preview runtime. The executor separately checks only features it does not implement and resolves browser-dependent values such as the preferred canvas format. Canvas size defaults to `100%`, resolution scale to `1`, and canvas format to `$preferred` when those properties are omitted.

The executor currently implements:

- Queue buffer writes from numeric arrays (interpreted as `f32` values) or `$uniforms`.
- Buffer-to-buffer copies.
- Compute passes, including pipeline selection, bind groups, and workgroup dispatch.
- Render passes with multiple color attachments, vertex buffers, optional index buffers, and indexed or non-indexed draws. Indexed draws specify `indexBuffer: { "buffer": "indices", "format": "uint16" }`; the optional `offset` and `size` describe its byte range.
- Buffer initialization from numeric data or a URL, and texture initialization from an image URL.
- Offscreen textures sized explicitly or to `"output"`. Output-sized textures are recreated when the preview drawing buffer changes size.

Queue writes are queue operations rather than command-encoder operations. The executor therefore submits any pending encoder segment before issuing a queue write, then continues with a fresh encoder. This preserves the order authored in the command buffer without a separate encoder-manager class.

The following schema features are recognized but not currently executed: depth/stencil render pipeline state and multisampled render pipelines. The executor reports these limitations when it prepares the program. The presentation canvas is single-sampled. Numeric arrays in `writeBuffer` are written as `f32`; buffer URLs are treated as raw bytes. Image URLs require browser CORS permission.

## Example

```json
{
  "main command buffer": {
    "frame_interval": 1,
    "fill uniforms": {
      "data": "$uniforms",
      "dst": "u"
    },
    "rendering": {
      "pipeline": "render0",
      "bind": ["our bindings"],
      "draw": 3,
      "attachments": [
        {
          "view": "canvas",
          "clearValue": [0.035, 0.045, 0.06, 1],
          "loadOp": "clear",
          "storeOp": "store"
        }
      ]
    }
  },
  "render0": {
    "topology": "triangle-list",
    "vertex": {
      "module": "our shader",
      "entry": "vs_main"
    },
    "fragment": {
      "module": "our shader",
      "entry": "fs_main",
      "targets": [{ "format": "$presentation" }]
    }
  },
  "our shader": {
    "code": "$editor0"
  },
  "u": {
    "size": 64,
    "usage": ["UNIFORM", "COPY_DST"]
  },
  "our bindings": {
    "bindings": ["u"]
  },
  "canvas": {
    "size": "100%",
    "resolution_scale": 1,
    "format": "$preferred"
  }
}
```
