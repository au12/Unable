export type GL = WebGL2RenderingContext;

export function openContext(canvas: HTMLCanvasElement, antialias: boolean): GL {
  const gl = canvas.getContext("webgl2", {
    alpha: false,
    antialias,
    depth: true,
    stencil: false,
    powerPreference: "high-performance",
    preserveDrawingBuffer: false,
  });
  if (!gl) throw new Error("This device or browser has no WebGL 2, which the game needs.");
  return gl;
}

/** What every shader may read about this frame, see common.ts. Whoever changes `data` counts `n` up. */
export const FRAME = { data: new Float32Array(28), n: 1 };

/** A shader pair with its uniforms looked up once. */
export class Program {
  readonly id: WebGLProgram;
  readonly u: Record<string, WebGLUniformLocation> = {};
  private readonly gl: GL;

  constructor(gl: GL, vs: string, fs: string, name: string) {
    this.gl = gl;
    const p = gl.createProgram()!;
    const parts: [number, string][] = [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, fs],
    ];
    const made = parts.map(([type, src]) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, `#version 300 es\n${src}`);
      gl.compileShader(s);
      gl.attachShader(p, s);
      return s;
    });
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = made.map((s) => gl.getShaderInfoLog(s)).join("\n") + gl.getProgramInfoLog(p);
      throw new Error(`Shader "${name}" failed: ${log}`);
    }
    for (const s of made) gl.deleteShader(s);
    this.id = p;
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i)!;
      const loc = gl.getUniformLocation(p, info.name);
      if (loc) this.u[info.name.replace("[0]", "")] = loc;
    }
  }

  use() {
    this.gl.useProgram(this.id);
    if (this.seen === FRAME.n || !this.u.u_frame) return;
    this.seen = FRAME.n;
    this.gl.uniform4fv(this.u.u_frame, FRAME.data);
  }
  private seen = 0;
  drop() {
    this.gl.useProgram(null);
    this.gl.deleteProgram(this.id);
  }
}

export interface Attr {
  loc: number;
  size: number;
  type: number;
  offset: number;
  norm?: boolean;
  int?: boolean;
}

export function vertexArray(gl: GL, data: AllowSharedBufferSource, stride: number, attrs: Attr[], indices?: AllowSharedBufferSource, usage: number = gl.STATIC_DRAW) {
  const vao = gl.createVertexArray()!;
  gl.bindVertexArray(vao);
  const vbo = gl.createBuffer()!;
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, data, usage);
  for (const a of attrs) {
    gl.enableVertexAttribArray(a.loc);
    if (a.int) gl.vertexAttribIPointer(a.loc, a.size, a.type, stride, a.offset);
    else gl.vertexAttribPointer(a.loc, a.size, a.type, a.norm ?? false, stride, a.offset);
  }
  let ibo: WebGLBuffer | null = null;
  if (indices) {
    ibo = gl.createBuffer()!;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ibo);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
  }
  gl.bindVertexArray(null);
  return { vao, vbo, ibo };
}
