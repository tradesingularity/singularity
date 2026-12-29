// The first screen: a golden and a marble hand come out of the dark and reach for the light between them. Then they only drift, and the light stands still.
import { Picture, soft, type Prog } from './picture';
import { SCENE } from './shaders';

const OPENING = 3.2;
/** the hands as they stand on a screen of this size: the width of the whole picture, and how far its light is from the top */
export const frame = (w: number, h: number) => { const phone = w <= 760, wide = phone ? w * 1.9 : Math.max(w * 1.18, h * 1.32); return { wide, light: (phone ? h * 0.09 : 0) + wide * 0.1631 }; };
export type HandsOptions = { calm: boolean; quick: boolean; failed: (x: unknown) => void };

export class Hands extends Picture {
  private at = -1; private lx = 0; private ly = 0;
  constructor(canvas: HTMLCanvasElement, private o: HandsOptions) { super(canvas, SCENE, [['gold', 'uGold'], ['gold-form', 'uGoldForm'], ['marble', 'uMarble'], ['marble-form', 'uMarbleForm']], o.calm, o.failed); this.start(); }
  protected began() { this.at = this.o.calm || this.o.quick ? OPENING : 0; }
  protected step(dt: number) { this.at = Math.min(OPENING, this.at + dt * (scrollY > 60 ? 4 : 1)); return `${this.at}|${this.W}|${this.H}`; }
  protected paint(u: Prog['u'], k: number, dt: number) {
    const gl = this.gl, { W, H, clock: t, at } = this, { wide, light } = frame(W, H), e = 1 - Math.exp(-dt * 3); this.lx += (this.mx - this.lx) * e; this.ly += (this.my - this.ly) * e;
    const far = (1 - soft((at - 0.35) / 2.7)) * 235, spark = soft((at - 0.2) / 0.7), day = soft((at - 0.4) / 1.6), draw = at >= OPENING ? 1.2 : 1.2 * soft((at - 0.2) / 2.1);
    gl.uniform2f(u.uCenter, (W / 2) * k, (H - light) * k); gl.uniform1f(u.uScale, (wide / 2000) * k); gl.uniform1f(u.uTime, t); gl.uniform1f(u.uHigh, H * k); gl.uniform2f(u.uTilt, -this.lx * 14, -this.ly * 10);
    gl.uniform3f(u.uA, -far - 1 + Math.sin(t * 0.43) * 7.5, Math.sin(t * 0.36 + 0.8) * 6.5, Math.sin(t * 0.31 + 0.6) * 0.0068 - far * 0.00006); gl.uniform3f(u.uB, far + 1 + Math.sin(t * 0.38 + 2.1) * 7, Math.sin(t * 0.33 + 1.3) * 6.5 - 2, Math.sin(t * 0.29 + 2.4) * 0.0064 + far * 0.00006);
    gl.uniform4f(u.uLight, 1000, 326, 64, spark); gl.uniform1f(u.uDay, day); gl.uniform1f(u.uDraw, draw);
    return { on: soft(at / 0.4), glow: 0.12 };
  }
}
