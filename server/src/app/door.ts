import { key } from '../chain/input.ts';
import { ChainError } from '../chain/types.ts';

export type Proof = { sealed: 'practice' | 'phala'; code: string; model: string; address: string; quote: string | null; canChange: string[]; cannotChange: string[] };
/** What the keeper sees of a coin right now. seen: ms. left: seconds until silence. */
export type Seen = { seen: number; left: number | null; mind: 'off' | 'thinking' | 'resting'; slices: number };

/** Our way to the keeper. We only ask it things, it never takes an order from us. */
export class Door {
  private url: string; private proved: { p: Promise<Proof | null>; until: number } | null = null; private last: Proof | null = null; /** when `coins` was asked, in ms of this computer */ asked = 0; coins: Record<string, Seen> = {};
  constructor(url: string) { this.url = url; }
  private async ask(path: string): Promise<unknown> { const r = await fetch(this.url + path, { signal: AbortSignal.timeout(5000) }); if (!r.ok) throw new Error(`The keeper answered ${r.status}`); return r.json(); }

  /** Where the fee key of a new coin goes. Without an answer there is no launch. */
  async address(mint: string): Promise<string> { try { return key(((await this.ask(`/address/${mint}`)) as { address: unknown }).address, 'The sealed wallet').toBase58(); } catch { throw Object.assign(new ChainError('The keeper that holds the sealed wallets does not answer right now, so nothing can launch. Try again in a moment.'), { status: 503 }); } }
  /** What the keeper says when somebody wants the money of a coin that belongs to its AI. */
  async take(mint: string): Promise<{ sol: string; refused: string }> { try { return await this.ask(`/take/${mint}`) as { sol: string; refused: string }; } catch { throw Object.assign(new ChainError('The sealed wallet does not answer right now. Try again in a moment.'), { status: 503 }); } }
  /** What the keeper says about itself. Asked once a minute, and again soon when it did not answer. */
  proof(): Promise<Proof | null> { if (!this.proved || this.proved.until < Date.now()) { const mine = this.proved = { until: Date.now() + 60_000, p: this.ask('/seal').then(p => (this.last = p as Proof), () => { mine.until = Date.now() + 3000; return this.last; }) }; } return this.proved.p; }
  /** Coins where something changed that people should see at once. */
  async look(): Promise<string[]> {
    const { coins } = (await this.ask('/watch')) as { coins: Record<string, Seen> }, old = this.coins; this.coins = coins; this.asked = Date.now();
    return Object.entries(coins).filter(([mint, c]) => { const o = old[mint]; return !o || o.seen !== c.seen || o.mind !== c.mind || (o.left === null) !== (c.left === null) || Math.abs((o.left ?? 0) - (c.left ?? 0)) > 600; }).map(([mint]) => mint);
  }
}
