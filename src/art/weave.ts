// Many thin lines of gold fly in from both sides and become the golden head.
import { FILES, SIZE, castGold, type Seat } from './bust';
import { Picture, soft, type Prog } from './picture';
import { TOP } from './shaders';

const LINES = `${TOP}
uniform sampler2D uCast; uniform vec2 uCenter; uniform float uScale, uTime, uGlow, uCome, uWide, uEdge;
const vec2 SIZE = vec2(${SIZE[0]}., ${SIZE[1]}.); const float N = 84.; const vec3 WARM = vec3(1., .36, .062), HOT = vec3(1., .70, .30);
void main(){
  vec2 q = vec2(gl_FragCoord.x - uCenter.x, uCenter.y - gl_FragCoord.y)/uScale + SIZE*.5; float H = SIZE.y/N;
  float calmer = uEdge < 0. ? 1. : mix(1., smoothstep(uEdge*.55, uEdge*1.25, gl_FragCoord.x), .86*smoothstep(330., 150., abs(q.y - 505.))); float r = length((q - SIZE*.5)*vec2(.92, 1.)), air = noise(q*.0042 + vec2(uTime*.021, -uTime*.013))*.62 + noise(q*.0113 - vec2(uTime*.024, 0.))*.38; vec3 c = vec3(.086, .0205, .0021)*uGlow*pow(max(0., 1. - r/1080.), 1.7)*(.72 + .56*air);
  float row = floor(q.y/H), f = q.y/H - row - .5; if (row >= 0. && row < N) {
    float k = fract(row*37./N + hash(row)*.12), v = clamp(uCome*1.9 - k*.9, 0., 1.); v = v*v*(3. - 2.*v); float far = 1. - v, side = mod(row, 2.)*2. - 1.;
    vec2 p = vec2(470. + (q.x - side*uWide*(.52 + .48*k)*far - 470.)/(1. + 1.9*far), q.y); vec2 t = vec2(p.x/SIZE.x, 1. - p.y/SIZE.y);
    if (t.x > .001 && t.x < .999) { vec4 g = textureLod(uCast, t, far*1.5); float px = 1./(H*uScale), wide = .5*(1. - .74*far), in_ = far < .002 ? 1. : smoothstep(wide + px, wide - px, abs(f)), core = exp(-abs(f)*H*uScale/1.4)*far;
      c = mix(c, g.rgb/max(g.a, .004)*mix(.55, 1., v), g.a*in_*(.16 + .84*v)*calmer); c += calmer*mix(WARM, HOT, .6)*core*g.a*(.55 + .7*pow(max(0., 1. - abs(fract(q.x*.0011 - side*uTime*.12 + hash(row + 4.)) - .5)*5.), 2.)); }
  }
  o = vec4(max(c, vec3(0.)), 1.);
}`;
export type WeaveOptions = { calm: boolean; seat: (w: number, h: number) => Seat; /** how much of it has come, 0 to 1 */ come: () => number; failed: (x: unknown) => void };
export class Weave extends Picture {
  private cast: WebGLTexture | null = null; private come = 0; private place: Seat = { x: 0.5, y: 0.5, high: 400 };
  constructor(canvas: HTMLCanvasElement, private o: WeaveOptions) { super(canvas, LINES, FILES, o.calm, o.failed); this.start(); }
  protected began() { this.cast = castGold(this); this.come = this.o.come(); }
  protected sized() { this.place = this.o.seat(this.W, this.H); }
  protected step(dt: number) { this.come += (this.o.come() - this.come) * (this.calm ? 1 : 1 - Math.exp(-dt * 9)); return `${this.come.toFixed(4)}|${this.W}|${this.H}`; }
  protected paint(u: Prog['u'], k: number) {
    const gl = this.gl, { W, H, place: p } = this, s = p.high / SIZE[1]; if (this.cast) this.hold('uCast', this.cast);
    gl.uniform2f(u.uCenter, p.x * W * k, (1 - p.y) * H * k); gl.uniform1f(u.uScale, s * k); gl.uniform1f(u.uTime, this.clock); gl.uniform1f(u.uCome, this.come); gl.uniform1f(u.uWide, W / s); gl.uniform1f(u.uEdge, W > 760 ? W * k * 0.36 : -1); gl.uniform1f(u.uGlow, 0.25 + 1.1 * soft(this.come));
    return { on: 1, glow: 0.13 };
  }
}
