# WGSL playground options

The options document is a label-keyed description of a WebGPU program. Top-level labels identify resources, pipelines, shader modules, bind groups, and command buffers. The parser derives internal IDs, labels, and kinds; those are runtime metadata and are not written into the JSON.

## Command buffers

A command buffer is inferred from its contents; its top-level key is an ordinary user label, not a reserved `commands` key. Its commands execute in JSON property order.

`frame_interval` controls scheduling:

- `0`: execute once during initialization.
- `1`: execute every animation frame.
- `N`: execute every Nth animation frame.

The default is `1`. This is an interval measured in frames, not a frequency in hertz.

Command kinds are inferred from their descriptor properties:

- `pipeline` + `workgroups`: compute pass.
- `pipeline` + `draw` + `attachments`: render pass.
- `data` + `dst`: queue buffer write.
- `src` + `dst`: buffer copy command.

Queue writes and copies are command-buffer commands too; they do not need a separate top-level command collection.

## Resources and pipelines

- Numeric `size` identifies a buffer. Uniform buffers are not a separate resource kind; set the WebGPU `UNIFORM` usage flag when required.
- Texture descriptors identify textures. The `canvas` entry represents both the preview surface and its renderable texture.
- Objects with `vertex` or `compute` identify render or compute pipelines.
- `topology` belongs directly to a render-pipeline descriptor.
- Objects with `code` identify shader modules. `$editor0` references the first editor source; future editors will be exposed as `$editor1`, etc.
- Bind groups use an object containing a `bindings` array and a `layout` pipeline reference. The order of `bindings` defines binding indexes; the order of bind-group references in a pass defines group indexes. No WGSL reflection is required to assign those indexes.
- If a bind group's `layout` is omitted and there is exactly one pipeline, that pipeline is selected automatically. Otherwise, specify its pipeline label. The pipeline's WebGPU automatic layout is used to obtain the bind-group layout.

## Runtime references

Runtime values are prefixed with `$`:

- `$editor0`: WGSL source in the first editor.
- `$uniforms`: built-in preview data written by a normal buffer-write command. It contains elapsed time, resolution, and mouse state in the established 64-byte host layout. The trailing frame counter is available at its established offset; shader structs may omit it if they do not use it, while preserving the preceding field offsets.
- `$preferred`: `navigator.gpu.getPreferredCanvasFormat()`.
- `$presentation`: the resolved canvas presentation format for a fragment target.

Other not-yet-reserved runtime names are intended to become user input controls (initially sliders). They are not assigned semantics yet.

## Derived values

The parser/runtime derives IDs, labels, and entry kinds from keys and descriptor shapes. The canvas defaults to CSS size `100%`, resolution scale `1`, and format `$preferred`. A render pipeline defaults to `triangle-list`; render attachments default to `loadOp: "clear"`, `storeOp: "store"`, and opaque-black clear color. Derived values are runtime-only and should not be serialized into the user's options.

## Execution model

The browser prepares the normalized program once, then executes the selected command buffer in its declared JSON order on each scheduled frame.

Preparation creates declared buffers, textures, samplers, shader modules, pipelines, and bind groups. Bind groups use the pipeline named by their `layout`; their group index is inferred from their position in a pass's `bind` array. The order of resources in a bind group's `bindings` array defines the binding indexes.

The executor currently implements:

- Queue buffer writes from numeric arrays (interpreted as `f32` values) or `$uniforms`.
- Buffer-to-buffer copies.
- Compute passes, including pipeline selection, bind groups, and workgroup dispatch.
- Render passes with multiple color attachments, vertex buffers, optional index buffers, and indexed or non-indexed draws. Indexed draws specify `indexBuffer: { "buffer": "indices", "format": "uint16" }`; the optional `offset` and `size` describe its byte range.
- Buffer initialization from numeric data or a URL, and texture initialization from an image URL.
- Offscreen textures sized explicitly or to `"output"`. Output-sized textures are recreated when the preview drawing buffer changes size.

Queue writes are queue operations rather than command-encoder operations. The executor therefore submits any pending encoder segment before issuing a queue write, then continues with a fresh encoder. This preserves the order authored in the command buffer without a separate encoder-manager class.

The following schema features are recognized but not currently executed: depth/stencil render pipeline state, multisampled render pipelines, and numeric runtime references in workgroup dimensions. The presentation canvas is single-sampled. Numeric arrays in `writeBuffer` are written as `f32`; buffer URLs are treated as raw bytes. Image URLs require browser CORS permission.

## Runtime references

- `$editor0`: source in the WGSL editor.
- `$uniforms`: a 64-byte host buffer containing elapsed time, canvas resolution/aspect ratio, mouse state, and frame number.
- `$preferred`: the browser's preferred canvas format.
- `$presentation`: the resolved canvas presentation format.

Other runtime variables are not assigned values yet. Numeric input controls are a later feature; an unresolved runtime reference is reported instead of being silently treated as a value.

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
    "layout": "render0",
    "bindings": ["u"]
  },
  "canvas": {
    "size": "100%",
    "resolution_scale": 1,
    "format": "$preferred"
  }
}
```
