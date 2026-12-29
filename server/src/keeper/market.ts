import type { PublicKey } from '@solana/web3.js';
import { didSay, askText, isSealed } from '../chain/entry.ts';
import type { Entry, Letter, Question, SealedPlan, Sign } from '../chain/entry.ts';
import type { CoinRef } from '../chain/types.ts';

export type Listed = { ref: CoinRef; about: string; /** messages that wait for an answer. Only used for the order in which they think */ asks?: number };
const TIMEOUT = 15_000;
/** The door to the market server. Nothing it says is believed: coins are checked on the chain, lines and signatures by their seals. */
export class Market {
  private url: string; private pages: string; private unsent: Letter[] = []; private line: Promise<unknown> = Promise.resolve();
  private front?: string;
  constructor(url: string, pages: string, front?: string) { this.url = url; this.pages = pages; this.front = front; }
  async ask(path: string, body?: unknown, at = this.url): Promise<unknown> { const r = await fetch(at + path, { signal: AbortSignal.timeout(TIMEOUT), ...(this.front && at === this.url && { headers: { 'x-front': this.front } }), ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }) }); if (!r.ok) throw Object.assign(new Error(`The market answered ${r.status} to ${path}: ${(await r.text()).slice(0, 160)}`), { status: r.status }); return r.json(); }
  private async list<T>(path: string, at?: string): Promise<T[]> { const v = await this.ask(path, undefined, at); if (!Array.isArray(v)) throw new Error(`The market sent no list for ${path}.`); return v as T[]; }

  coins() { return this.list<Listed>('/coins'); }
  /** The last "I am here" of every wallet that launched a coin. It comes from the address the public uses: when people can't reach our page, we can't either, and then nobody is called silent. */
  signs() { return this.list<Sign>('/signs', this.pages); }
  /** Lines of a coin that its own wallet really signed: all steps and takeovers, and the newest of the others. */
  async lines(mint: string, keeper: PublicKey): Promise<Entry[]> { return (await this.list<Entry>(`/lines/${mint}`)).filter(e => { try { return e.coin === mint && isSealed(keeper, e); } catch { return false; } }); }
  /** Open messages for this AI, really signed by who they say. */
  async questions(mint: string): Promise<Question[]> { return (await this.list<Question>(`/questions/${mint}`)).filter(q => q && typeof q.text === 'string' && didSay(q.from, askText({ mint, text: q.text, at: q.at }), q.signature)).slice(0, 5); }
  async day(mint: string): Promise<{ trades: number; holders: number }> { const v = (await this.ask(`/coin/${mint}`)) as { day?: { trades?: unknown }; people?: unknown }, n = (x: unknown) => (Number.isSafeInteger(x) ? (x as number) : 0); return { trades: n(v.day?.trades), holders: n(v.people) }; }
  plan(p: SealedPlan) { return this.ask('/plan', p); }

  tell(l: Letter) { this.unsent.push(l); if (this.unsent.length > 2000) this.unsent.shift(); }
  waiting(mint: string) { return this.unsent.filter(l => l.entry.coin === mint).map(l => l.entry); }
  /** Lines wait here until the market has them. One it refuses for good is dropped, so it can't hold up the others. */
  post(): Promise<void> { const p = this.line.then(async () => { for (let l; (l = this.unsent[0]); ) { try { await this.ask('/entry', l); } catch (x) { if ((x as { status?: number }).status !== 400) return; console.error('keeper: a line was refused:', l.entry.kind, String((x as Error).message).slice(0, 200)); } this.unsent.splice(this.unsent.indexOf(l), 1); } }); this.line = p.catch(() => {}); return p; }
}
