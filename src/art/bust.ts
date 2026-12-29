// The head of the logo. Marble at first, with one bar of gold. Gold grows through it slice by slice, the slices can slide apart, and more golden heads can step out behind it.
import { Picture, clamp, mix, soft, type Prog } from './picture';
import { TOP } from './shaders';

export const SIZE = [940, 1010] as const;
/** The eight cuts of the logo: top, bottom, and where they end in the hair. In points of bust.webp. */
const CUTS = [[165, 184, 420], [242.5, 265.5, 486], [329.6, 354, 450], [413.5, 435, 440], [500.5, 523.4, 402], [582, 604, 404], [663.3, 684, 404], [739.6, 761, 386]] as const;
/** where every slice begins on the left */
const LEFT = [215, 166, 98, 87, 101, 127, 171, 221, 267];
/** the order in which the slices turn to gold: first the bar that is gold in the logo, then around it */
export const ORDER = [3, 4, 2, 5, 1, 6, 0, 7, 8];
const f = (x: number) => x.toFixed(2), list = (n: string, v: number[]) => `const float ${n}[${v.length}] = float[${v.length}](${v.map(f).join(',')});`;
const EDGES = [0, ...CUTS.map((c) => (c[0] + c[1]) / 2), SIZE[1]];

/** Shared by the living head and by the golden one that is drawn once and then used many times. */
const SKIN = `
uniform sampler2D uSkin, uForm; uniform vec2 uTilt; uniform vec3 uKey; uniform float uFill[9], uTime, uInner;
const vec2 SIZE = vec2(${SIZE[0]}., ${SIZE[1]}.); const vec3 WARM = vec3(1., .36, .062), HOT = vec3(1., .70, .30);
${list('E', EDGES)} ${list('T', [0, ...CUTS.map((c) => c[1])])} ${list('B', [...CUTS.map((c) => c[0]), SIZE[1]])} ${list('X', LEFT)} ${list('N', [0, ...CUTS.map((c) => c[2])])}
/** how far the gold has come in a slice, in points from the left. The front is not straight, it follows the veins */
float front(int i, vec2 p){ float from = i == 3 ? 300. : X[i] - 60., wave = (noise(p*.021 + float(i)*9.) - .5)*96. + (noise(p*.075) - .5)*26.; return mix(from, 1010., uFill[i]) - p.x + wave*smoothstep(0., .08, uFill[i])*smoothstep(1., .93, uFill[i]); }
/** the room the gold mirrors: a big soft light on the upper left, a low warm one on the right, two thin bars, dark everywhere else */
float bell(float x, float w){ x /= w; return exp(-x*x); }
vec3 room(vec3 r){
  float up = -r.y, sky = smoothstep(-.35, .95, up*.80 - r.x*.45 + r.z*.18), bars = bell(up - .34 - r.x*.10, .30)*.34 + bell(up + .22 + r.x*.16, .22)*.12, low = bell(r.x - .74, .26)*bell(up + .34, .40);
  return vec3(1., .57, .185)*(.030 + 1.05*sky*sky*sky) + vec3(1., .68, .28)*bars*smoothstep(-.9, .5, r.z) + vec3(1., .34, .055)*low*.95;
}
vec4 look(sampler2D t, vec2 u, vec2 gx, vec2 gy){ return textureGrad(t, u, gx, gy); }
vec4 skin(int i, vec2 p0, vec2 gx, vec2 gy){
  vec2 u = p0/SIZE; if (u.x < .002 || u.x > .998 || u.y < .002 || u.y > .998) return vec4(0);
  vec2 third = vec2(1./3., 1.); float deep = look(uForm, vec2(clamp(u.x, .003, .997) + 2., u.y)*third, gx*third, gy*third).r; vec2 p = p0 + uTilt*(deep - .55); u = clamp(p/SIZE, vec2(.003), vec2(.997));
  vec4 m = look(uSkin, u, gx, gy); if (m.a < .003) return vec4(0);
  vec3 n = vec3(look(uForm, u*third, gx*third, gy*third).r, look(uForm, vec2(u.x + 1., u.y)*third, gx*third, gy*third).r, 0.)*2. - 1.; n.z = sqrt(max(.0025, 1. - dot(n.xy, n.xy)));
  float L = dot(m.rgb, vec3(.3, .59, .11)), l = pow(max(L, 0.), .4545), bar = i == 3 ? smoothstep(430., 330., p.x)*step(T[3], p.y)*step(p.y, B[3] + 1.) : 0.;
  // marble: the stone of the logo, a little light that moves with the mouse, and the warm shine of the gold around it
  vec3 stone = mix(m.rgb*(.90 + .42*(dot(n, uKey) - .62)), m.rgb*(1.18 + .16*sin(uTime*.9 + p.x*.011)), bar);
  // gold: the light and dark of the stone, and on top the room it mirrors
  vec3 s = vec3(look(uForm, u*third, gx*third*9., gy*third*9.).r, look(uForm, vec2(u.x + 1., u.y)*third, gx*third*9., gy*third*9.).r, 0.)*2. - 1.; s.z = sqrt(max(.0025, 1. - dot(s.xy, s.xy))); vec3 r = reflect(vec3(0., 0., -1.), normalize(s*.86 + n*.14)); // polished: the small dents of the stone don't show in the mirror
  float a = l*sqrt(l), hollow = smoothstep(.10, .62, l), rim = pow(1. - n.z, 3.);
  vec3 base = pow(vec3(.12 + 1.22*a, .025 + .80*a, .52*a*a), vec3(2.2)), gold = base*.62 + room(r)*mix(.12, 1., hollow)*(.42 + .62*l) + HOT*pow(max(0., dot(normalize(uKey + vec3(0, 0, 1)), n)), 42.)*.55*hollow + WARM*rim*.38;
  // a slow band of light that wanders over the metal
  gold += gold*HOT*.9*bell(p.x*.8 + p.y*.45 - 1500.*fract(uTime*.045) + 120., 70.)*hollow;
  gold = mix(gold, m.rgb*1.35 + gold*.25, bar*.75);
  float y = dot(gold, vec3(.3, .59, .11)); gold = mix(y*mix(vec3(1.98, .79, .15), vec3(1.66, .88, .27), smoothstep(0., .5, y)), gold, clamp(y*.62 - .02, .12, .66));
  // (the line above) clean metal: whatever is pale or grey takes the colour of gold, only the brightest lights stay light
  float d = front(i, p), g = smoothstep(-1.2, 1.6, d), run = smoothstep(0., .03, uFill[i])*smoothstep(1., .97, uFill[i]);
  vec3 c = mix(stone, gold, g);
  c += (mix(HOT, vec3(1., .93, .80), .35)*2.9*exp(-abs(d)/2.6) + WARM*(1.05*exp(-abs(d)/15.) + .30*exp(-max(0., -d)/70.)*step(d, 0.)*(L + .25)))*run;
  // where a gold slice touches a marble one, the seam glows too
  float up = p.y - E[i], down = E[i + 1] - p.y, closed = 1. - uInner; if (i > 0) { float o = smoothstep(-2., 2., front(i - 1, p)), k = abs(o - g); c += (HOT*1.5*exp(-up/1.5) + WARM*.55*exp(-up/11.)*(L + .2)*(1. - g))*k*closed; } if (i < 8) { float o = smoothstep(-2., 2., front(i + 1, p)), k = abs(o - g); c += (HOT*1.5*exp(-down/1.5) + WARM*.55*exp(-down/11.)*(L + .2)*(1. - g))*k*closed; }
  return vec4(c, m.a);
}`;

const LIVING = `${TOP} ${SKIN}
uniform float uEdge; uniform sampler2D uCast; uniform vec2 uCenter; uniform float uScale, uShift[9], uLift[9], uGlow, uCrowd, uDay;
/** the heads behind: how far to the side, how large, how bright, how late */
const vec4 MORE[6] = vec4[6](vec4(-1.21, .33, .20, .50), vec4(1.21, .33, .20, .50), vec4(-.88, .50, .40, .26), vec4(.88, .50, .40, .26), vec4(-.50, .72, .72, 0.), vec4(.50, .72, .72, 0.));
void main(){
  vec2 q = vec2(gl_FragCoord.x - uCenter.x, uCenter.y - gl_FragCoord.y)/uScale + SIZE*.5, gx = vec2(1./uScale, 0.)/SIZE, gy = vec2(0., -1./uScale)/SIZE;
  float r = length((q - SIZE*.5)*vec2(.92, 1.)), air = noise(q*.0042 + vec2(uTime*.021, -uTime*.013))*.62 + noise(q*.0113 - vec2(uTime*.024, 0.))*.38;
  vec3 c = vec3(.086, .0205, .0021)*uGlow*pow(max(0., 1. - r/1080.), 1.7)*(.72 + .56*air);
  if (uCrowd > .001) for (int i = 0; i < 6; i++) {
    vec4 h = MORE[i]; float v = clamp(uCrowd*1.55 - h.w, 0., 1.); v = v*v*(3. - 2.*v); if (v <= 0.) continue;
    vec2 at = SIZE*.5 + vec2(h.x*SIZE.x*v, 14.*sin(uTime*.4 + float(i)*1.7)*(1. - h.y)), w = (q - at)/mix(h.y, 1., (1. - v)*.35) + SIZE*.5, t = w/SIZE; if (t.x < 0. || t.x > 1. || t.y < 0. || t.y > 1.) continue;
    vec4 g = textureGrad(uCast, vec2(t.x, 1. - t.y), gx/h.y, gy/h.y); c = mix(c, g.rgb/max(g.a, .004)*h.z*.9 + vec3(.030, .0072, .0007)*(1. - h.z), g.a*v*(uEdge < 0. ? 1. : smoothstep(uEdge*.88, uEdge*1.32, gl_FragCoord.x)));
  }
  // the sides of the slices, seen where they have opened. Above the eyes one looks at them from below, under the eyes from above
  vec4 side = vec4(0); const float EYE = 470., DEEP = 34.;
  if (uInner > .001) for (int j = 0; j < 9; j++) {
    for (int k = 0; k < 2; k++) {
      if ((k == 0 && j == 0) || (k == 1 && j == 8)) continue; float x = q.x - uShift[j], cut = k == 0 ? N[j] : N[j + 1], y = (k == 0 ? (x < cut - 8. ? T[j] : E[j]) : (x < cut - 8. ? B[j] : E[j + 1])) + uLift[j], h = DEEP*uInner*clamp(abs(y - EYE)/330., .16, 1.), t = (k == 0 ? y - q.y : q.y - y)/h;
      if ((k == 0) != (y > EYE) || t < 0. || t > 1.) continue;
      vec2 p = vec2(470. + (x - 470.)*(1. + .045*t), y - uLift[j] + (k == 0 ? 3. : -3.)); vec4 m = textureLod(uSkin, clamp(p/SIZE, vec2(.003), vec2(.997)), 0.); if (m.a < .02) continue;
      float g = smoothstep(-2., 2., front(j, p)), v = noise(vec2(p.x*.05, t*3. + float(j))), edge = exp(-t*h/1.6);
      vec3 s = mix(vec3(.20, .185, .165)*(1. - .82*t)*(.8 + .4*v), vec3(.62, .27, .055)*(1. - .72*t)*(.75 + .5*v), g) + mix(vec3(.55, .50, .44), HOT*1.5, g)*edge*.8 + WARM*pow(t, 1.6)*(.30 + .75*g)*(.7 + .6*v);
      side = vec4(s, m.a);
    }
  }
  c = mix(c, side.rgb*uDay, side.a*smoothstep(0., .12, uInner));
  for (int i = 0; i < 9; i++) {
    float top = E[i] + uLift[i], low = E[i + 1] + uLift[i]; float in_ = clamp((q.y - top)*uScale + .5, 0., 1.)*clamp((low - q.y)*uScale + .5, 0., 1.); if (in_ <= 0.) continue;
    vec4 s = skin(i, q - vec2(uShift[i], uLift[i]), gx, gy); c = mix(c, s.rgb*uDay, s.a*mix(1., in_, step(.002, uInner)));
  }
  o = vec4(max(c, vec3(0.)), 1.);
}`;
/** The whole head in gold, with nothing around it. */
export const CAST = `${TOP} ${SKIN} uniform vec2 uCast; void main(){ vec2 p = vec2(gl_FragCoord.x, gl_FragCoord.y)/uCast*SIZE; p.y = SIZE.y - p.y; vec2 gx = vec2(1./uCast.x, 0.), gy = vec2(0., -1./uCast.y); int i = 8; for (int k = 0; k < 9; k++) if (p.y >= E[k] && p.y < E[k + 1]) i = k; vec4 s = skin(i, p, gx, gy); o = vec4(s.rgb*s.a, s.a); }`;
export const FILES: [string, string][] = [['bust', 'uSkin'], ['bust-form', 'uForm']], KEY: [number, number, number] = [-0.42, -0.5, 0.76];

/** How the head looks at one moment. */
export type Pose = { /** 0 to 9 slices of gold */ gold: number; /** how far the slices have slid apart, 0 to 1 */ open: number; /** the heads behind it, 0 to 1 */ crowd: number };
/** Middle in shares of the canvas, and its height in pixels. */
export type Seat = { x: number; y: number; high: number };
export type BustOptions = { calm: boolean; seat: (w: number, h: number) => Seat; failed: (x: unknown) => void; /** moved by the scroll. Without it the head goes where set() sends it */ pose?: () => Pose };

export class Bust extends Picture {
  /** slices of gold now, and where they are going. show: seconds since an AI took it over in front of our eyes */
  gold = 0; aim = 0; show = -1; private now: Pose = { gold: 0, open: 0, crowd: 0 }; private place: Seat = { x: 0.5, y: 0.5, high: 400 }; private born = 0; private lx = 0; private ly = 0; private cast: WebGLTexture | null = null; private lit = new Array<number>(9).fill(0);
  constructor(canvas: HTMLCanvasElement, private o: BustOptions) { super(canvas, LIVING, FILES, o.calm, o.failed); if (o.calm) this.born = 9; this.start(); }
  protected began() { if (this.o.pose) this.cast = castGold(this); }
  protected sized() { this.place = this.o.seat(this.W, this.H); }
  /** 1 to 8 slices of gold for a human, 9 when an AI has it. at once = without the show */
  set(gold: number, atOnce = false) { const aim = clamp(gold, 0, 9); if (aim === 9 && this.aim < 9 && !atOnce && !this.calm) this.show = 0; if (aim < 9) this.show = -1; this.aim = aim; if (atOnce || this.calm) this.gold = aim; }

  protected step(dt: number) {
    this.born += dt; if (this.o.pose) { const to = this.o.pose(), k = this.calm || this.born < 0.1 ? 1 : 1 - Math.exp(-dt * 9), n = this.now; this.now = { gold: mix(n.gold, to.gold, k), open: mix(n.open, to.open, k), crowd: mix(n.crowd, to.crowd, k) }; }
    else {
      if (this.show >= 0) { this.show += dt; this.gold += (soft((this.show - 0.5) / 2.1) * 9 - this.gold) * (this.gold < soft((this.show - 0.5) / 2.1) * 9 ? 1 - Math.exp(-dt * 9) : 0); if (this.show > 5) { this.show = -1; this.gold = 9; } }
      else { const d = this.aim - this.gold; this.gold = Math.abs(d) < 0.003 ? this.aim : this.gold + d * (1 - Math.exp(-dt * 2.4)); }
      this.now = { gold: this.gold, open: this.show >= 0 ? soft(this.show / 0.9) * (1 - soft((this.show - 2.2) / 1.5)) : 0, crowd: 0 };
    }
    return `${this.now.gold.toFixed(3)}|${this.now.open.toFixed(3)}|${this.now.crowd.toFixed(3)}|${this.W}|${this.H}`;
  }
  protected paint(u: Prog['u'], k: number, dt: number) {
    const gl = this.gl, { W, H, clock: t, now, place: p } = this, e = 1 - Math.exp(-dt * 4); this.lx += (this.mx - this.lx) * e; this.ly += (this.my - this.ly) * e;
    const on = soft(this.born / 1.1), open = now.open, small = 1 - 0.3 * now.crowd, s = (p.high / SIZE[1]) * small; for (let i = 0; i < 9; i++) this.lit[ORDER[i]] = soft(clamp(now.gold - i));
    if (now.gold <= 1) this.lit[3] = 0; else this.lit[3] = soft(clamp((now.gold - 1) / 0.9)); // the first slice is the bar of the logo itself
    gl.uniform2f(u.uCenter, p.x * W * k, (1 - p.y) * H * k); gl.uniform1f(u.uScale, s * k); gl.uniform1f(u.uTime, t); gl.uniform1fv(u['uFill[0]'], this.lit); gl.uniform1f(u.uInner, open); gl.uniform1f(u.uEdge, W > 760 ? W * k * 0.34 : -1); gl.uniform1f(u.uGlow, on * (0.42 + 0.92 * (now.gold / 9) + 0.5 * open)); gl.uniform1f(u.uCrowd, this.cast ? now.crowd : 0); gl.uniform1f(u.uDay, on);
    gl.uniform1fv(u['uShift[0]'], Array.from({ length: 9 }, (_, i) => Math.sin(i * 2.1 + 0.35) * open * 104 + Math.sin(t * 0.5 + i) * 2.4 * open)); gl.uniform1fv(u['uLift[0]'], Array.from({ length: 9 }, (_, i) => (i - 4) * 15 * open));
    gl.uniform2f(u.uTilt, -this.lx * 15 + Math.sin(t * 0.31) * 2.6, -this.ly * 11 + Math.sin(t * 0.23 + 1) * 2.2); gl.uniform3f(u.uKey, ...unit(KEY[0] + this.lx * 0.5, KEY[1] + this.ly * 0.4, KEY[2])); if (this.cast) this.hold('uCast', this.cast);
    return { on, glow: 0.13 };
  }
}
export const unit = (x: number, y: number, z: number): [number, number, number] => { const d = Math.hypot(x, y, z); return [x / d, y / d, z / d]; };
/** Draws the golden head once, a little larger than its picture. */
export function castGold(p: Picture) { const w = 1128, h = 1212; return p.bake(CAST, w, h, (gl, u) => { gl.uniform2f(u.uCast, w, h); gl.uniform1fv(u['uFill[0]'], new Array(9).fill(1)); gl.uniform1f(u.uTime, 0); gl.uniform1f(u.uInner, 0); gl.uniform2f(u.uTilt, 0, 0); gl.uniform3f(u.uKey, ...unit(...KEY)); }); }
