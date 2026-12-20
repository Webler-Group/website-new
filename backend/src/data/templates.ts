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
        source: `struct ShaderUniforms {
    time: f32, // Elapsed playback time in seconds.
    resolution: vec3<f32>, // Canvas width, height, and aspect ratio.
    mouse: vec4<f32>, // xy: cursor while LMB is held; zw: last click, in pixels.
    frame: u32, // Zero-based playback frame.
};

@group(0) @binding(0)
var<uniform> u: ShaderUniforms;

@vertex
fn vs_main(@builtin(vertex_index) vertex_index: u32) -> @builtin(position) vec4<f32> {
    var positions = array<vec2<f32>, 4>(
        vec2<f32>(-1.0, -1.0),
        vec2<f32>( 1.0, -1.0),
        vec2<f32>(-1.0,  1.0),
        vec2<f32>( 1.0,  1.0)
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
`,
        cssSource: `{
    "draw_count": 4,
    "draw_mode": "triangle-strip"
}`,
        jsSource: ""
    }

];

export default templates;
