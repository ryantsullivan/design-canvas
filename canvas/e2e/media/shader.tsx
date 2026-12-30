import { useEffect, useRef } from 'react';

const VERTEX = `#version 300 es
in vec2 at;
void main() { gl_Position = vec4(at, 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 size;
uniform vec3 from;
uniform vec3 to;
out vec4 color;
void main() { color = vec4(mix(from, to, step(0.5, gl_FragCoord.x / size.x)), 1.0); }`;

/** A colour of the kit as three numbers from 0 to 1. */
function rgb(name: string): number[] {
  const pen = document.createElement('canvas').getContext('2d')!;
  pen.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name);
  pen.fillRect(0, 0, 1, 1);
  return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map((n) => n / 255);
}

export default function Shader() {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const canvas = ref.current!;
    const gl = canvas.getContext('webgl2');
    if (!gl) return;
    const program = gl.createProgram()!;
    for (const [type, code] of [
      [gl.VERTEX_SHADER, VERTEX],
      [gl.FRAGMENT_SHADER, FRAGMENT],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, code);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.linkProgram(program);
    gl.useProgram(program);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.uniform2f(gl.getUniformLocation(program, 'size'), canvas.width, canvas.height);
    gl.uniform3fv(gl.getUniformLocation(program, 'from'), rgb('--color-accent'));
    gl.uniform3fv(gl.getUniformLocation(program, 'to'), rgb('--color-danger'));
    let frame = 0;
    // It stops after a while. Without a graphics card it would slow down every test beside this one.
    let left = 30;
    const draw = () => {
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (--left > 0) frame = requestAnimationFrame(draw);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, []);
  return <canvas ref={ref} width={400} height={300} style={{ width: '100%', display: 'block' }} />;
}
