/** How sharp a moving picture may be. A slow graphics chip gets a softer picture, never a slower one. But when a phone or a laptop saves its battery, the browser itself draws only every second picture. Then a softer one brings nothing, so the sharp one comes back and stays. */
export class Pace {
  private took = 0; private slow = 0; private frames = 0; private before = 0; private state: 'open' | 'trying' | 'soft' | 'capped' = 'open';
  constructor(public sharp: number, private least = 0.75, private full = sharp) {}
  /** true when the sharpness has changed */
  step(ms: number): boolean {
    if (this.state === 'capped' || !(ms > 0 && ms < 200)) return false; this.took += ms; this.slow += ms > 19.5 ? 1 : 0; if (++this.frames < 50) return false;
    const mean = this.took / this.frames, late = this.slow > 22; this.took = this.slow = this.frames = 0;
    if (this.state === 'trying') { const helped = mean < this.before * 0.85; this.state = helped ? 'soft' : 'capped'; if (helped && late) return this.to(this.sharp - 0.25); return this.to(helped ? this.sharp : this.full); }
    if (!late) return false; if (this.state === 'open') { this.state = 'trying'; this.before = mean; return this.to(Math.min(this.sharp, 1)); } return this.to(this.sharp - 0.25);
  }
  /** nothing to see: what was counted so far says nothing */
  rest() { this.took = this.slow = this.frames = 0; }
  private to(x: number) { const next = Math.max(this.least, x), changed = next !== this.sharp; this.sharp = next; return changed; }
}
