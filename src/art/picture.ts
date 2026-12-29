// What every moving picture of the site shares: the graphics chip, the textures, the glow, and a clock that never lets a slow computer stutter.
import { Pace } from './pace';
import { DOWN, FINAL, QUAD, UP } from './shaders';

type Gl = WebGL2RenderingContext;
export type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
type Target = { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number };
export const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x)), soft = (x: number) => { const t = clamp(x); return t * t * (3 - 2 * t); }, mix = (a: number, b: number, t: number) => a + (b - a) * t;

export abstract class Picture {
  protected gl: Gl; private progs: { scene: Prog; down: Prog; up: Prog; final: Prog }; private tex: WebGLTexture[] = []; protected scene!: Target; private chain: Target[] = []; private ups: Target[] = []; private raf = 0; private off: (() => void)[] = []; protected gone = false; private seen = true;
  protected W = 0; protected H = 0; private pace = new Pace(1.75); private last = 0; private shown = '';
  clock = 0; ready = false; protected mx = 0; protected my = 0;

  /** files: name and the uniform it goes to. Names that end in -form are shapes, the others are colours. */
  constructor(protected canvas: HTMLCanvasElement, scene: string, private files: [string, string][], protected calm: boolean, private failed: (x: unknown) => void) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'high-performance' }); if (!gl) throw new Error('This browser has no WebGL2.'); this.gl = gl;
    if (!gl.getExtension('EXT_color_buffer_float') && !gl.getExtension('EXT_color_buffer_half_float')) throw new Error('This graphics chip can’t draw bright light.'); gl.bindVertexArray(gl.createVertexArray());
    this.progs = { scene: this.prog(scene), down: this.prog(DOWN), up: this.prog(UP), final: this.prog(FINAL) };
  }
  protected start() { this.load().catch((x) => { if (!this.gone) this.failed(x); }); this.size(); this.listen(); this.raf = requestAnimationFrame(this.tick); }
  /** the textures are here */
  protected began() {}
  /** Moves everything on. What it returns is only looked at in the calm version: the same words mean the same picture, so nothing is drawn. null = nothing to see. */
  protected abstract step(dt: number): string | null;
  protected abstract paint(u: Prog['u'], k: number, dt: number): { on: number; glow: number };
  protected sized() {}

  protected prog(fs: string): Prog {
    const gl = this.gl, p = gl.createProgram()!; for (const [k, src] of [[gl.VERTEX_SHADER, QUAD], [gl.FRAGMENT_SHADER, fs]] as const) { const s = gl.createShader(k)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); }
    gl.linkProgram(p); const u: Prog['u'] = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i)!.name; u[n] = gl.getUniformLocation(p, n); } return { p, u };
  }
  private async load() {
    const gl = this.gl; this.tex = await Promise.all(this.files.map(async ([name]) => {
      let r: Response | null = null; for (let i = 0; i < 3 && !r?.ok; i++) r = await fetch(`/art/${name}.webp`).catch(() => null); if (!r?.ok) throw new Error(`${name} is missing`); const b = await createImageBitmap(await r.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }); if (this.gone) throw new Error('gone');
      const t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, name.endsWith('-form') ? gl.RGBA8 : gl.SRGB8_ALPHA8, gl.RGBA, gl.UNSIGNED_BYTE, b); gl.generateMipmap(gl.TEXTURE_2D); this.wrap(gl.LINEAR_MIPMAP_LINEAR); b.close(); return t;
    })); this.ready = true; this.began();
  }
  /** Draws something once into a picture of its own, with everything the textures have, and gives it back. */
  bake(fs: string, w: number, h: number, set: (gl: Gl, u: Prog['u']) => void): WebGLTexture {
    const gl = this.gl, { p, u } = this.prog(fs), to = this.target(w, h); gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, w, h); gl.useProgram(p); this.wear(u); set(gl, u); this.fill(); gl.deleteFramebuffer(to.f); gl.deleteProgram(p); gl.bindTexture(gl.TEXTURE_2D, to.t); gl.generateMipmap(gl.TEXTURE_2D); this.wrap(gl.LINEAR_MIPMAP_LINEAR); return to.t;
  }
  private wear(u: Prog['u']) { this.tex.forEach((x, i) => this.bind(i, x, u[this.files[i][1]])); }
  /** One more picture for the scene, behind the ones from the start. */
  protected hold(name: string, t: WebGLTexture) { this.bind(this.tex.length, t, this.progs.scene.u[name]); }
  private wrap(min: number) { const gl = this.gl; for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, min], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v); }
  private target(w: number, h: number): Target { const gl = this.gl, t = gl.createTexture()!, f = gl.createFramebuffer()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, w, h, 0, gl.RGBA, gl.HALF_FLOAT, null); this.wrap(gl.LINEAR); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); return { t, f, w, h }; }
  private size(again = false) {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h || (!again && w === this.W && h === this.H && this.scene)) return; this.W = w; this.H = h; const dpr = Math.min(devicePixelRatio || 1, 2); this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    const k = Math.min(dpr, this.pace.sharp); for (const x of [this.scene, ...this.chain, ...this.ups]) if (x) { this.gl.deleteTexture(x.t); this.gl.deleteFramebuffer(x.f); } this.scene = this.target(Math.round(w * k), Math.round(h * k)); this.chain = []; this.ups = []; let a = this.scene.w, b = this.scene.h; for (let i = 0; i < 6; i++) { a = Math.max(2, a >> 1); b = Math.max(2, b >> 1); this.chain.push(this.target(a, b)); if (i < 5) this.ups.push(this.target(a, b)); }
    this.shown = ''; this.sized(); if (this.ready) this.draw();
  }
  protected on<T extends Event>(t: EventTarget, n: string, f: (e: T) => void, o?: AddEventListenerOptions) { t.addEventListener(n, f as EventListener, o); this.off.push(() => t.removeEventListener(n, f as EventListener, o)); }
  private listen() {
    const see = new ResizeObserver(() => this.size()), eye = new IntersectionObserver((e) => { this.seen = e[e.length - 1].isIntersecting; }, { rootMargin: '80px' }); see.observe(this.canvas); eye.observe(this.canvas); this.off.push(() => { see.disconnect(); eye.disconnect(); });
    this.on<PointerEvent>(window, 'pointermove', (e) => { if (e.pointerType === 'touch') return; const r = this.canvas.getBoundingClientRect(); this.mx = clamp((e.clientX - r.left) / this.W) * 2 - 1; this.my = clamp((e.clientY - r.top) / this.H) * 2 - 1; });
    this.on(this.canvas, 'webglcontextlost', (e) => { e.preventDefault(); if (!this.gone) this.failed(new Error('The graphics chip let go.')); });
  }
  dispose() { this.gone = true; cancelAnimationFrame(this.raf); this.off.forEach((f) => f()); this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }

  protected tick = (now: number) => {
    this.raf = requestAnimationFrame(this.tick); const real = now - this.last, dt = Math.min(0.05, real / 1000 || 0.016); this.last = now; if (!this.ready || !this.scene) return; // hidden pictures have no size yet
    if (!this.calm && this.seen) this.clock += dt;
    const same = this.step(dt); if (!this.seen || same === null) { this.pace.rest(); return; }
    if (!this.calm && this.pace.step(real)) this.size(true);
    if (this.calm && same === this.shown) return; this.shown = same; this.draw(dt);
  };
  draw(dt = 0) {
    if (!this.scene) return;
    const gl = this.gl, u = this.use('scene', this.scene); this.wear(u); const { on, glow } = this.paint(u, this.scene.w / this.W, dt); this.fill();
    let from = this.scene; this.chain.forEach((to, i) => { const u = this.use('down', to); this.bind(0, from.t, u.uFrom); gl.uniform2f(u.uStep, 1 / to.w, 1 / to.h); gl.uniform1f(u.uCut, i ? 0 : 0.5); this.fill(); from = to; });
    for (let i = this.ups.length - 1; i >= 0; i--) { const to = this.ups[i], u = this.use('up', to); this.bind(0, from.t, u.uFrom); this.bind(1, this.chain[i].t, u.uAdd); gl.uniform2f(u.uStep, 1 / to.w, 1 / to.h); gl.uniform1f(u.uMix, 0.86); this.fill(); from = to; }
    const f = this.use('final', null); this.bind(0, this.scene.t, f.uScene); this.bind(1, from.t, f.uBloom); gl.uniform2f(f.uRes, this.canvas.width, this.canvas.height); gl.uniform1f(f.uGlow, glow); gl.uniform1f(f.uFrame, Math.floor(this.clock * 60)); gl.uniform1f(f.uFade, on); this.fill();
  }
  private use(n: keyof Picture['progs'], to: Target | null) { const gl = this.gl, { p, u } = this.progs[n]; gl.bindFramebuffer(gl.FRAMEBUFFER, to?.f ?? null); gl.viewport(0, 0, to?.w ?? this.canvas.width, to?.h ?? this.canvas.height); gl.useProgram(p); return u; }
  protected fill() { this.gl.drawArrays(this.gl.TRIANGLES, 0, 3); }
  private bind(i: number, t: WebGLTexture, u: WebGLUniformLocation | null) { this.gl.activeTexture(this.gl.TEXTURE0 + i); this.gl.bindTexture(this.gl.TEXTURE_2D, t); this.gl.uniform1i(u, i); }
}
