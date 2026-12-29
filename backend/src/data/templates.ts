import { config } from "../confg";

const wgslProductionSource = `struct ShaderUniforms {
    time: f32, // Elapsed playback time in seconds.
    resolution: vec3<f32>, // Canvas width, height, and aspect ratio.
    mouse: vec4<f32>, // xy: cursor while LMB is held; zw: last click, in pixels.
    frame: u32, // Zero-based playback frame.
};

@group(0) @binding(0)
var<uniform> u: ShaderUniforms;

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> @builtin(position) vec4<f32> {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 3.0, -1.0),
        vec2<f32>(-1.0,  3.0)
    );
    return vec4<f32>(positions[vertex_index], 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let uv = position.xy / u.resolution.xy;
    let aspectCorrected = (uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(u.resolution.z, 1.0);

    // One animated band keeps the default example inexpensive.
    let band = 0.5 + 0.5 * sin((uv.x + uv.y * 0.35) * 12.0 - u.time * 1.5);
    let background = mix(vec3<f32>(0.025, 0.055, 0.12), vec3<f32>(0.10, 0.42, 0.58), band);

    // A small highlight follows the pointer while the left mouse button is held.
    let mouseDown = all(u.mouse.xy >= vec2<f32>(0.0));
    let mouseUV = u.mouse.xy / u.resolution.xy;
    let mouseDistance = length((uv - mouseUV) * vec2<f32>(u.resolution.z, 1.0));
    let mouseGlow = select(0.0, 1.0 - smoothstep(0.015, 0.06, mouseDistance), mouseDown);

    // The last click is marked by a compact ring.
    let hasClick = all(u.mouse.zw >= vec2<f32>(0.0));
    let clickUV = u.mouse.zw / u.resolution.xy;
    let clickDistance = length((uv - clickUV) * vec2<f32>(u.resolution.z, 1.0));
    let ringRadius = 0.025 + f32(u.frame % 90u) / 90.0 * 0.025;
    let clickRing = select(
        0.0,
        1.0 - smoothstep(0.004, 0.012, abs(clickDistance - ringRadius)),
        hasClick
    );

    let color = background
        + mouseGlow * vec3<f32>(0.65, 0.38, 0.12)
        + clickRing * vec3<f32>(0.25, 0.55, 0.8)
        + vec3<f32>(abs(aspectCorrected.y) * 0.015);

    return vec4<f32>(color, 1.0);
}
`;

const wgslDevelopmentSource = `struct ShaderUniforms {
    time: f32, // Elapsed playback time in seconds.
    resolution: vec3<f32>, // Canvas width, height, and aspect ratio.
    mouse: vec4<f32>, // xy: cursor while LMB is held; zw: last click, in pixels.
    frame: u32, // Zero-based playback frame.
};

@group(0) @binding(0)
var<uniform> u: ShaderUniforms;

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> @builtin(position) vec4<f32> {
    var positions = array<vec2<f32>, 3>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 3.0, -1.0),
        vec2<f32>(-1.0,  3.0)
    );
    return vec4<f32>(positions[vertex_index], 0.0, 1.0);
}

@fragment
fn fs_main(@builtin(position) position: vec4<f32>) -> @location(0) vec4<f32> {
    let uv = position.xy / u.resolution.xy;
    let p = (uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(u.resolution.z, 1.0);
    let radius = length(p);

    // Time drives the flowing bands and radial waves.
    let flow = sin(p.x * 8.0 + sin(p.y * 6.0 + u.time) * 1.5 - u.time * 1.7);
    let rings = 0.5 + 0.5 * sin(radius * 34.0 - u.time * 2.4 + flow * 1.4);
    let shimmer = 0.5 + 0.5 * sin((p.x - p.y) * 20.0 + u.time * 1.2);
    let glow = exp(-radius * 3.2);

    // The current pointer position is valid only while the left button is held.
    let mouseDown = all(u.mouse.xy >= vec2<f32>(0.0));
    let mouseUV = u.mouse.xy / u.resolution.xy;
    let mouseDistance = length((uv - mouseUV) * vec2<f32>(u.resolution.z, 1.0));
    let mouseGlow = select(0.0, exp(-mouseDistance * 32.0), mouseDown);

    // A ring marks the last left click and animates using the frame counter.
    let hasClick = all(u.mouse.zw >= vec2<f32>(0.0));
    let clickUV = u.mouse.zw / u.resolution.xy;
    let clickDistance = length((uv - clickUV) * vec2<f32>(u.resolution.z, 1.0));
    let ringRadius = 0.025 + f32(u.frame % 90u) / 90.0 * 0.04;
    let clickRing = select(
        0.0,
        (0.5 + 0.5 * sin(clickDistance * 48.0 - u.time * 3.0)) *
            exp(-clickDistance * 3.0) *
            (1.0 - smoothstep(0.0, 0.01, abs(clickDistance - ringRadius))),
        hasClick
    );

    // Resolution and aspect ratio are used to keep the pattern circular.
    let deep = vec3<f32>(0.025, 0.045, 0.13);
    let aurora = vec3<f32>(0.12, 0.62, 0.78);
    let color = mix(deep, aurora, rings)
        + glow * vec3<f32>(0.22, 0.12, 0.30)
        + shimmer * vec3<f32>(0.035, 0.025, 0.08)
        + mouseGlow * vec3<f32>(0.9, 0.55, 0.18)
        + clickRing * vec3<f32>(0.08, 0.32, 0.48);

    return vec4<f32>(color, 1.0);
}
`;

const templates = [
    {
        language: "web",
        source: `<!DOCTYPE html>
<html lang="en">
<head>
    <meta charset="UTF-8">
    <meta name="viewport" content="width=device-width, initial-scale=1.0">
    <title>Document</title>
</head>
<body>
    <h1>Hello world</h1>
</body>
</html>
`,
        cssSource: `body {
    
}
`,
        jsSource: ""
    },
    {
        language: "c",
        source: `#include <stdlib.h>
#include <stdio.h>

int main(int argc, char ** argv){
  printf("Hello World\\n");
  return 0;
}
`, 
        cssSource: "", jsSource: ""
    },
    {
        language: "cpp",
        source: `#include <iostream>

using namespace std;

int main(int argc, char ** argv){
  cout << "Hello World" << endl;
  return 0;
}
`, 
        cssSource: "", jsSource: ""
    },
    {
        language: "python",
        source: `print("Hello World")
`, 
        cssSource: "", jsSource: ""
    },
    {
        language: "nodejs",
        source: `console.log("Hello world");
`, 
        cssSource: "", jsSource: ""
    },
    {
        language: "ruby",
        source: `puts "Hello world"
`, 
        cssSource: "", jsSource: ""
    },
    {
        language: "lua",
        source: `print("Hello world")
`,
        cssSource: "", jsSource: ""
    },
    {
        language: "csharp",
        source: `Console.WriteLine("Hello World");
`,
        cssSource: "", jsSource: ""
    },
    {
        language: "go",
        source: `package main

import "fmt"

func main() {
    fmt.Println("Hello World")
}
`,
        cssSource: "", jsSource: ""
    },
    {
        language: "rust",
        source: `fn main() {
    println!("Hello World");
}
`,
        cssSource: "", jsSource: ""
    },
    {
        language: "kotlin",
        source: `fun main() {
    println("Hello World")
}
`,
        cssSource: "", jsSource: ""
    },
    {
        language: "typescript",
        source: `const message: string = "Hello World";
console.log(message);
`,
        cssSource: "", jsSource: ""
    },
    {
        language: "java",
        source: `public class Main {
    public static void main(String[] args) {
        System.out.println("Hello, World!");
    }
}
`,
        cssSource: "", jsSource: ""
    },
    {
        language: "wgsl",
        source: config.nodeEnv === "development"
            ? wgslDevelopmentSource
            : wgslProductionSource,
        cssSource: `{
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
            "targets": [
                { "format": "$presentation" }
            ]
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
}`,
        jsSource: ""
    }

];

export default templates;
