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
        language: "shader",
        source: `struct ShaderUniforms {
    // Milliseconds elapsed since this shader preview started.
    time: f32,
    // Canvas drawing-buffer dimensions in physical pixels.
    width: f32,
    height: f32,
};

@group(0) @binding(0)
var<uniform> uniforms: ShaderUniforms;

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
    let size = vec2<f32>(uniforms.width, uniforms.height);
    let uv = position.xy / size;

    // Correct for the canvas aspect ratio before calculating radial patterns.
    let p = (uv - vec2<f32>(0.5, 0.5)) * vec2<f32>(uniforms.width / uniforms.height, 1.0);
    let radius = length(p);
    let elapsed = uniforms.time * 0.001;

    let flow = sin(p.x * 8.0 + sin(p.y * 6.0 + elapsed) * 1.5 - elapsed * 1.7);
    let rings = 0.5 + 0.5 * sin(radius * 34.0 - elapsed * 2.4 + flow * 1.4);
    let shimmer = 0.5 + 0.5 * sin((p.x - p.y) * 20.0 + elapsed * 1.2);
    let glow = exp(-radius * 3.2);

    let deep = vec3<f32>(0.025, 0.045, 0.13);
    let aurora = vec3<f32>(0.12, 0.62, 0.78);
    let color = mix(deep, aurora, rings) +
        glow * vec3<f32>(0.22, 0.12, 0.30) +
        shimmer * vec3<f32>(0.035, 0.025, 0.08);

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
