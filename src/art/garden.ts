// Roses of marble that turn to gold, loose petals and a silk of thin gold lines. Only ever a background: cut off by the edges, dimmed, and nothing is drawn when none of it is on the screen.
import { Pace } from './pace';
type Gl = WebGL2RenderingContext;
type M3 = [number, number, number, number, number, number, number, number, number];
/** One thing in the garden. x and y are shares of the screen, s its size (10 = as high as the screen). */
export type Plant = { kind: 'rose' | 'petal' | 'silk'; x: number; y: number; z?: number; s: number; rx?: number; ry?: number; rz?: number; /** brightness */ dim: number; /** soft, as if far behind */ far?: boolean };
/** Where it is right now. gold: a height in the room, everything below it burns. fade and open from 0 to 1. */
export type Mood = { x: number; y: number; gold: number; open?: number; fade?: number; silk?: number };

const NOISE = `
float h1(vec3 p){ p = fract(p*.3183099 + .1); p *= 17.; return fract(p.x*p.y*p.z*(p.x + p.y + p.z)); }
float ns(vec3 x){ vec3 i = floor(x), f = fract(x); f = f*f*(3. - 2.*f); return mix(mix(mix(h1(i), h1(i + vec3(1,0,0)), f.x), mix(h1(i + vec3(0,1,0)), h1(i + vec3(1,1,0)), f.x), f.y), mix(mix(h1(i + vec3(0,0,1)), h1(i + vec3(1,0,1)), f.x), mix(h1(i + vec3(0,1,1)), h1(i + 1.), f.x), f.y), f.z); }`;
const EYE = 5 / Math.tan(Math.PI / 12), SEE = `uniform float uAspect; uniform mat3 uTurn; uniform vec3 uAt; uniform float uSize;
vec4 see(vec3 w){ float z = ${EYE.toFixed(4)} - w.z; return vec4(w.x*${(EYE / 5).toFixed(5)}/uAspect, w.y*${(EYE / 5).toFixed(5)}, (z*1.02 - 1.01*2.), z); }`;
const HEAD = '#version 300 es\nprecision highp float;\n';
// a petal is a strip that bends up and curls out at its end. Thirty of them around one middle are a rose
const ROSE_V = `${HEAD}${SEE}
layout(location=0) in vec2 aS; layout(location=1) in vec4 aA; uniform float uT, uOpen, uSeed; out vec3 vN, vW, vO; out vec2 vS; out float vK;
vec3 P(vec2 s){ float u = s.x, k = aA.x, sd = aA.w, v = s.y*(1. - .13*u*u - .2*u*u*u*u - .02*sin(u*5. + sd)*s.y);
  float L = mix(.86, 1.5, k), a0 = mix(.32, 1.5, smoothstep(0., .85, k)), up = mix(-.2, .98, pow(k, 1.25))*uOpen, ro = mix(.35, 1.75, smoothstep(.12, .8, k))*mix(.3, 1., uOpen);
  float r = .012, h = 0.; for (int i = 0; i < 9; i++) { float t = (float(i) + .5)/9.*v, q = smoothstep(.66, 1.02, t), a = mix(a0, up, smoothstep(0., .5, t)) + ro*q*q*(1. + .35*sin(u*3. + sd*2.)); r += sin(a)*v*L/9.; h += cos(a)*v*L/9.; }
  r *= 1. + .085*u; r += .03*k*sin(u*4. + sd)*v*v; float f = aA.y + u*aA.z*(1. - .18*v*k); h += sin(uT*.5 + aA.y*2. + uSeed)*.012*v*k; return vec3(r*cos(f), h - .35, r*sin(f)); }
void main(){ vec3 p = P(aS); float e = .014; vec3 du = P(aS + vec2(e, 0.)) - P(aS - vec2(e, 0.)), dv = P(vec2(aS.x, min(aS.y + e, 1.))) - P(vec2(aS.x, max(aS.y - e, 0.))), n = cross(du, dv); n = length(n) < 1e-9 ? vec3(0., 1., 0.) : normalize(n);
  vS = aS; vK = aA.x; vO = p + aA.w*.7; vN = uTurn*n; vW = uTurn*p*uSize + uAt; gl_Position = see(vW); }`;
const ROSE_F = `${HEAD}${NOISE}
uniform float uGold, uDim; in vec3 vN, vW, vO; in vec2 vS; in float vK; out vec4 o;
void main(){ vec3 n = normalize(vN), v = normalize(vec3(0., 0., ${EYE.toFixed(4)}) - vW); if (dot(n, v) < 0.) n = -n;
  vec3 key = normalize(vec3(-.5, .8, .62)), back = normalize(vec3(.6, -.2, -.6)), h = normalize(key + v); float d = max(dot(n, key), 0.), wrap = dot(n, key)*.5 + .5, rim = pow(1. - max(dot(n, v), 0.), 3.);
  // deep between the petals it is dark, and each petal throws a soft shadow on the foot of the next one
  float foot = smoothstep(.12, .95, vS.y), ao = mix(.035, 1., foot*foot*(3. - 2.*foot))*mix(.55, 1., smoothstep(0., .55, vK)), fold = 1. - .30*smoothstep(.55, 1., abs(vS.x))*(1. - smoothstep(.72, 1., vS.y));
  ao *= fold; float through = pow(max(dot(-n, key)*.5 + .5, 0.), 2.)*smoothstep(.35, .95, vS.y); // thin stone lets a little light through
  float a = ns(vO*vec3(1.4, 2.6, 1.4) + ns(vO*2.2)*3.), b = ns(vO*vec3(4.6, 6.2, 4.6) + ns(vO*5.)*2.2), vein = pow(1. - abs(a*2. - 1.), 11.)*.15 + pow(1. - abs(b*2. - 1.), 14.)*.075;
  vec3 stone = vec3(.88, .85, .81)*(1. - vein)*(.97 + .05*b)*(d*.74 + wrap*wrap*.30 + .025)*ao + vec3(.95, .78, .62)*through*.10*ao + pow(max(dot(n, h), 0.), 40.)*.15*ao + vec3(1., .45, .12)*(max(dot(n, back), 0.)*.28 + rim*.26)*ao;
  float lip = max(smoothstep(.955, .995, vS.y), smoothstep(.965, 1., abs(vS.x))*smoothstep(.45, .9, vS.y)), y = vW.y*5.5, w = fwidth(y), line = smoothstep(.045 + w, .045, abs(fract(y) - .5));
  vec3 r = reflect(-v, n); float up = r.y*.75 - r.x*.35 + r.z*.25, sky = smoothstep(-.2, 1., up), s1 = (up - .22)/.09, s2 = (up + .18)/.07, strip = exp(-s1*s1)*.40 + exp(-s2*s2)*.15;
  vec3 gold = mix(vec3(.13, .042, .006), vec3(.98, .60, .20), sky*sky*wrap)*ao + vec3(1., .80, .46)*(strip*wrap + pow(max(dot(n, h), 0.), 26.)*.55)*ao + vec3(1., .5, .12)*rim*.46*ao + vec3(1., .78, .42)*(lip*.62 + line*.13*wrap)*mix(.3, 1., ao);
  float f = uGold - (vW.y*.5 + vW.x*.1) + (ns(vW*1.3) - .5)*1.3 + (ns(vW*5.) - .5)*.16, g = smoothstep(-.03, .03, f), ember = exp(-f*f*64.), near = exp(-max(0., -f)*3.4)*step(f, 0.)*(1. - step(uGold, -12.));
  vec3 c = (mix(stone, gold, g) + vec3(1., .64, .24)*ember*1.05 + stone*vec3(1., .42, .10)*near*.55)*uDim; c = c/(c*.2 + 1.)*1.1; o = vec4(pow(c, vec3(.88)), 1.); }`;
const SILK_V = `${HEAD}${NOISE}${SEE} layout(location=0) in vec2 aS; uniform float uT; out vec2 vU; out float vH;
void main(){ vU = aS; vec3 p = vec3((aS.x - .5)*26., (aS.y - .5)*7., 0.); float a = ns(vec3(aS.x*2.6 - uT*.05, aS.y*1.1, uT*.04)) - .5, b = ns(vec3(aS.x*6. - uT*.07, aS.y*2.6, uT*.06 + 7.)) - .5; vH = a*2. + b*.5; p.y += vH*2.9 + sin(aS.x*4. + uT*.08)*.5; p.z += a*4.; gl_Position = see(uTurn*p*uSize + uAt); }`;
const SILK_F = `${HEAD} uniform float uDim, uGold; in vec2 vU; in float vH; out vec4 o;
void main(){ float y = vU.y*34., w = fwidth(y), line = smoothstep(w*1.5, 0., abs(fract(y) - .5))*min(1., .8/w*.35 + .25), e = smoothstep(0., .25, vU.x)*smoothstep(1., .75, vU.x)*smoothstep(0., .3, vU.y)*smoothstep(1., .7, vU.y); vec3 c = mix(vec3(.52, .49, .45), vec3(1., .55, .16), uGold)*(line*(.46 + .8*max(vH, -.4)) + .022)*e*uDim; c = clamp(c, 0., 1.); o = vec4(c, max(c.r, max(c.g, c.b))); }`;
const SOFT_V = `${HEAD}out vec2 u; void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); u = p; gl_Position = vec4(p*2. - 1., 0., 1.); }`;
const SOFT_F = `${HEAD}uniform sampler2D uFrom; uniform vec2 uStep; in vec2 u; out vec4 o; void main(){ vec4 c = vec4(0.); float all = 0.; for (int y = -3; y <= 3; y++) for (int x = -3; x <= 3; x++) { float k = exp(-float(x*x + y*y)/6.5); c += texture(uFrom, u + vec2(x, y)*uStep)*k; all += k; } o = c/all; }`;

const times = (a: M3, b: M3) => [0, 1, 2].flatMap((c) => [0, 1, 2].map((r) => a[r] * b[c * 3] + a[r + 3] * b[c * 3 + 1] + a[r + 6] * b[c * 3 + 2])) as M3;
const about = { x: (t: number): M3 => [1, 0, 0, 0, Math.cos(t), Math.sin(t), 0, -Math.sin(t), Math.cos(t)], y: (t: number): M3 => [Math.cos(t), 0, -Math.sin(t), 0, 1, 0, Math.sin(t), 0, Math.cos(t)], z: (t: number): M3 => [Math.cos(t), Math.sin(t), 0, -Math.sin(t), Math.cos(t), 0, 0, 0, 1] };
/** a flat grid of a times b fields */
function grid(a: number, b: number, from: number) { const p: number[] = [], ix: number[] = []; for (let j = 0; j <= b; j++) for (let i = 0; i <= a; i++) p.push(from + (i / a) * (1 - from), Math.max(from < 0 ? 0.003 : 0, j / b)); for (let j = 0; j < b; j++) for (let i = 0; i < a; i++) { const o = j * (a + 1) + i; ix.push(o, o + 1, o + a + 1, o + 1, o + a + 2, o + a + 1); } return { p: new Float32Array(p), ix: new Uint16Array(ix) }; }

export class Garden {
  private gl: Gl; private rose: Prog; private silk: Prog; private soft: Prog; private shapes: Record<Plant['kind'], { vao: WebGLVertexArrayObject; n: number; many: number }>; private far: { t: WebGLTexture; f: WebGLFramebuffer; w: number; h: number } | null = null;
  private W = 0; private H = 0; private pace = new Pace(1.5); private mx = 0; private tx = 0; private last = 0; private off: (() => void)[] = []; gone = false;
  constructor(private canvas: HTMLCanvasElement, private plants: Plant[]) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: true, premultipliedAlpha: true, powerPreference: 'high-performance' }); if (!gl) throw new Error('This browser has no WebGL2.'); this.gl = gl;
    this.rose = this.prog(ROSE_V, ROSE_F); this.silk = this.prog(SILK_V, SILK_F); this.soft = this.prog(SOFT_V, SOFT_F); const N = 30;
    this.shapes = { rose: this.shape(grid(22, 28, -1), Array.from({ length: N }, (_, i) => { const k = Math.pow(i / (N - 1), 0.85); return [k, i * 2.39996, 1.5 - 0.72 * k, i * 1.37]; })), petal: this.shape(grid(18, 22, -1), [[0.85, 0, 0.55, 2]]), silk: this.shape(grid(200, 44, 0), null) };
    const size = () => this.size(), move = (e: PointerEvent) => { if (e.pointerType !== 'touch') this.tx = e.clientX / innerWidth - 0.5; }, lost = (e: Event) => { e.preventDefault(); this.gone = true; }; size(); addEventListener('resize', size); addEventListener('pointermove', move, { passive: true }); canvas.addEventListener('webglcontextlost', lost); this.off.push(() => { removeEventListener('resize', size); removeEventListener('pointermove', move); });
  }
  private prog(vs: string, fs: string): Prog { const gl = this.gl, p = gl.createProgram()!; for (const [k, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) { const s = gl.createShader(k)!; gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s) ?? 'shader'); } gl.linkProgram(p); const u: Prog['u'] = {}; for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) { const n = gl.getActiveUniform(p, i)!.name; u[n] = gl.getUniformLocation(p, n); } return { p, u }; }
  private shape(g: ReturnType<typeof grid>, petals: number[][] | null) { const gl = this.gl, vao = gl.createVertexArray()!; gl.bindVertexArray(vao); const put = (d: Float32Array, at: number, n: number, each: number) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, n, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(at, each); }; put(g.p, 0, 2, 0); if (petals) put(new Float32Array(petals.flat()), 1, 4, 1); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, g.ix, gl.STATIC_DRAW); gl.bindVertexArray(null); return { vao, n: g.ix.length, many: petals?.length ?? 1 }; }
  private size() {
    const w = this.canvas.clientWidth, h = this.canvas.clientHeight; if (!w || !h) return; const gl = this.gl, k = Math.min(this.pace.sharp, devicePixelRatio || 1); this.W = w; this.H = h; this.canvas.width = Math.round(w * k); this.canvas.height = Math.round(h * k); if (this.far) { gl.deleteTexture(this.far.t); gl.deleteFramebuffer(this.far.f); this.far = null; }
    if (!this.plants.some((p) => p.far)) return; const fw = Math.round(w * 0.24), fh = Math.round(h * 0.24), t = gl.createTexture()!, f = gl.createFramebuffer()!, d = gl.createRenderbuffer(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, fw, fh, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); for (const [a, b] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, a, b);
    gl.bindRenderbuffer(gl.RENDERBUFFER, d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, fw, fh); gl.bindFramebuffer(gl.FRAMEBUFFER, f); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, d); this.far = { t, f, w: fw, h: fh };
  }
  /** Draws everything once. moods: one for each plant, null when it is not on the screen. */
  draw(t: number, moods: (Mood | null)[], now = performance.now()) {
    if (this.gone || !this.W) return; const gl = this.gl, seen = this.plants.map((p, i) => ({ p, i, m: moods[i] })).filter((x) => x.m && x.m.y > -0.7 && x.m.y < 1.7 && (x.m.fade ?? 1) > 0.004) as { p: Plant; i: number; m: Mood }[];
    if (this.last && this.pace.step(now - this.last)) this.size(); this.last = now; this.mx += (this.tx - this.mx) * 0.04; const far = seen.filter((x) => x.p.far);
    if (this.far && far.length) { gl.bindFramebuffer(gl.FRAMEBUFFER, this.far.f); gl.viewport(0, 0, this.far.w, this.far.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); for (const x of far) this.one(x, t); }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    if (this.far && far.length) { gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.useProgram(this.soft.p); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.far.t); gl.uniform1i(this.soft.u.uFrom, 0); gl.uniform2f(this.soft.u.uStep, 1 / this.far.w, 1 / this.far.h); gl.bindVertexArray(null); gl.drawArrays(gl.TRIANGLES, 0, 3); }
    for (const x of seen) if (x.p.kind === 'silk') this.one(x, t); for (const x of seen) if (x.p.kind !== 'silk' && !x.p.far) this.one(x, t);
  }
  private one({ p, i, m }: { p: Plant; i: number; m: Mood }, t: number) {
    const gl = this.gl, silk = p.kind === 'silk', { p: prog, u } = silk ? this.silk : this.rose, z = p.z ?? 0, k = 1 - z / EYE, q = i * 2.3, asp = this.W / this.H, at: [number, number, number] = [(m.x - 0.5 + this.mx * 0.012 * (1 + z * 0.1)) * 10 * asp * k, (0.5 - m.y) * 10 * k, z]; let turn: M3;
    if (silk) turn = about.z(p.rz ?? 0); else if (p.kind === 'petal') { at[0] += Math.sin(t * 0.23 + q) * 0.5; at[1] += Math.sin(t * 0.31 + q) * 0.35; turn = times(about.x(t * 0.13 + q), times(about.y(t * 0.19 + q), about.z(t * 0.11 + q))); } else turn = times(about.z((p.rz ?? 0) + Math.sin(t * 0.21 + q) * 0.03), times(about.x((p.rx ?? 1.05) + Math.sin(t * 0.27 + q) * 0.035), about.y((p.ry ?? 0) + t * 0.018 + this.mx * 0.25)));
    gl.useProgram(prog); gl.uniform1f(u.uAspect, asp); gl.uniformMatrix3fv(u.uTurn, false, turn); gl.uniform3f(u.uAt, ...at); gl.uniform1f(u.uSize, p.s); gl.uniform1f(u.uT, t); gl.uniform1f(u.uDim, p.dim * (m.fade ?? 1)); gl.uniform1f(u.uGold, silk ? m.silk ?? 1 : m.gold);
    if (silk) { gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); } else { gl.uniform1f(u.uOpen, m.open ?? 1); gl.uniform1f(u.uSeed, i * 1.9); gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); }
    const s = this.shapes[p.kind]; gl.bindVertexArray(s.vao); gl.drawElementsInstanced(gl.TRIANGLES, s.n, gl.UNSIGNED_SHORT, 0, s.many); gl.bindVertexArray(null);
  }
  dispose() { this.gone = true; this.off.forEach((f) => f()); this.gl.getExtension('WEBGL_lose_context')?.loseContext(); }
}
type Prog = { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> };
