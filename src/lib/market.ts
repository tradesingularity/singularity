'use client';
import { useMemo, useSyncExternalStore } from 'react';
import { AWAKE } from './mind';

/** Where the live server is. Without it the market is empty. No page can show an example coin. */
export const API = (process.env.NEXT_PUBLIC_API ?? '').replace(/\/$/, ''), LIVE = !!API;
export const CENTER = '$SNGL';

export type Who = 'human' | 'ai' | 'born';
export type How = 'ascension' | 'betrayal' | 'silence' | 'dayone' | 'born';
/** One coin. Money in dollars, see docs/TAKEOVER.md. */
export type Coin = {
  id: string; name: string; sign: string; usd: number | null; parent: string | null; picture?: string; about?: string; x?: string; site?: string; launcher?: string; /** the sealed wallet */ keeper?: string;
  who: Who; how: How | null; crossed: { at: number; signature: string; usd: number } | null; /** gold slices of the head, 1 to 9 */ slices: number; /** worth over the last ten minutes */ average: number | null; /** where the AI takes over. 0 = at the launch */ point: number; /** what each of the nine slices needs */ steps: number[];
  mission: string; /** hours */ silent: number; /** last sign of the human */ seen: number; /** seconds until silence */ left: number | null; share: { human: number; ai: number; singularity: number }; sold: boolean; purse: { sol: string; parent: string } | null; mind: 'off' | 'thinking' | 'resting'; /** the last update the AI wrote */ words: string;
};
export type Kind = 'launch-born' | 'step' | 'crossed' | 'sold' | 'collect' | 'costs' | 'update' | 'answer' | 'page' | 'launch' | 'wait' | 'rest';
/** One line in the log of a coin. */
export type Entry = { id: string; coin: string; at: number; kind: Kind; text: string; why: string; cost: string | null; signature: string | null; seal?: string };
export type News = { signature: string; coin: string; trader: string; side: 'buy' | 'sell'; sol: string; tokens: string; at: number };
/** $SNGL at Raydium. `cap` in SOL. `raised` is null once it has left the launchpad. */
export type Official = { cap: number; raised: { sol: number; of: number } | null };
export type Market = { official?: Official | null; state: 'loading' | 'ready' | 'lost'; fake: boolean; center: string; minutes: number; startUsd: number; points: { early: number; graduation: number }; solUsd: number; /** what a launch costs in SOL */ launchSol: number; sealed: string; /** $SNGL in the wallets of the AIs */ held: { units: string; usd: number }; coins: Map<string, Coin>; news: News[]; log: Entry[] };

/** base units of a coin, for reading */
export const amount = (units: string | bigint) => { const n = Number(units) / 1e6; return !n ? '0' : n >= 1e9 ? `${(n / 1e9).toFixed(2)}B` : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1)}K` : n >= 1 ? n.toFixed(1) : n.toFixed(4); };
export const usd = (n: number | null) => (n === null ? 'unknown' : n >= 1e6 ? `$${(n / 1e6).toFixed(2)}M` : n >= 1000 ? `$${(Math.floor(n / 100) * 100).toLocaleString('en-US')}` : `$${Math.floor(n)}`);
export const day = (at: number) => new Date(at).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' }), clock = (at: number) => new Date(at).toLocaleTimeString('en-GB');
export const exactly = (at: number) => `${day(at)}, ${clock(at)}`;
const many = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
export const lasts = (s: number) => (s < 90 ? many(Math.max(1, Math.round(s)), 'second') : s < 3500 ? many(Math.round(s / 60), 'minute') : s < 172_800 ? many(Math.round(s / 3600), 'hour') : many(Math.round(s / 86_400), 'day'));
export const ago = (at: number, now = Date.now()) => ((now - at) / 1000 < 8 ? 'just now' : `${lasts((now - at) / 1000)} ago`);
export const HOW: Record<How, string> = { ascension: 'Ascension', betrayal: 'Betrayal', silence: 'Silence', dayone: 'Day one', born: 'Born AI' };
export const LABEL: Record<Who, string> = { human: 'Human', ai: 'AI', born: 'Born AI' };
/** slice k of nine needs start * (point / start) ^ ((k - 1) / 8), the same rule as on the server */
export const stepsTo = (point: number, start: number) => Array.from({ length: 9 }, (_, i) => (point ? start * (point / start) ** (i / 8) : 0));
export const slicesAt = (steps: number[], worth: number) => Math.max(1, steps.filter((s) => worth >= s).length);

export const ask = async <T,>(path: string, body?: unknown): Promise<T> => {
  let r: Response; try { r = await fetch(API + path, body === undefined ? undefined : { method: 'POST', body: body instanceof Blob ? body : JSON.stringify(body) }); } catch { throw Object.assign(new Error('The market can’t be reached right now. Try again in a moment.'), { unclear: true }); }
  const v = (await r.json().catch(() => ({ error: 'The market gave no clear answer. Try again.', unclear: true }))) as T & { error?: string; moved?: boolean; refused?: boolean; unclear?: boolean }; if (!r.ok || v.error) throw Object.assign(new Error(v.error ?? 'Something went wrong. Try again.'), { moved: !!v.moved, refused: !!v.refused, unclear: !!v.unclear }); return v;
};

type Card = Omit<Coin, 'id' | 'sign' | 'usd' | 'picture' | 'keeper'> & { mint: string; ticker: string; picture: string; cap: number | null; keeper: string | null };
type Moves = { version: string; solUsd: number; official?: Official | null; caps: Record<string, number>; trades: News[] };
type State = { version?: string } & Pick<Market, 'fake' | 'minutes' | 'startUsd' | 'points' | 'solUsd' | 'launchSol' | 'held' | 'official'> & { center: string | null; keeper: { sealed: string }; coins: Card[]; trades: News[]; log: Entry[] };
const RULES = { minutes: 10, launchSol: 0.11, startUsd: 2350, points: { early: 20_000, graduation: 50_000 } }, NONE = { units: '0', usd: 0 };
/** Holds the market of this page. One line to the server brings the news of all coins. */
class Wire {
  now: Market = LIVE ? { ...RULES, state: 'loading', fake: false, center: '', solUsd: 0, sealed: '', held: NONE, coins: new Map(), news: [], log: [] } : { ...RULES, state: 'ready', fake: false, center: '', solUsd: 0, sealed: '', held: NONE, coins: new Map(), news: [], log: [] };
  private tell = new Set<() => void>(); private cards = new Map<string, Card>(); private line: EventSource | null = null; private open = false; private soon = 0; private ears = new Set<(mint: string) => void>(); private tries = 0; private closing = 0; private clock = 0; private version = ''; private mine = new Map<string, { card: Card; until: number }>(); private touched = Date.now();
  subscribe = (f: () => void) => { this.tell.add(f); clearTimeout(this.closing); if (LIVE && !this.open) { this.open = true; void this.load(); this.connect(); } return () => { this.tell.delete(f); if (LIVE && !this.tell.size) this.closing = window.setTimeout(() => { this.line?.close(); this.line = null; clearInterval(this.clock); this.open = false; }, 4000); }; };
  snapshot = () => this.now;
  /** Tells you the moment a coin goes over to its AI, while you look. */
  crossing(f: (mint: string) => void) { this.ears.add(f); return () => void this.ears.delete(f); }

  /** A coin this very page just launched. The list of the others may be a few seconds old, so it stays until they know it too. */
  add(card: unknown) { const c = card as Card; if (!c?.mint) return; this.mine.set(c.mint, { card: c, until: Date.now() + 60_000 }); this.cards.set(c.mint, c); this.build(); }
  /** Without the AI part there is no open line. The page asks every few seconds for what moved, and only while somebody looks at it. */
  private poll() {
    for (const e of ['pointermove', 'keydown', 'scroll', 'touchstart']) addEventListener(e, () => { this.touched = Date.now(); }, { passive: true }); document.addEventListener('visibilitychange', () => { if (!document.hidden && this.open) { this.touched = Date.now(); void this.move(); } });
    this.clock = window.setInterval(() => { if (!document.hidden && Date.now() - this.touched < 300_000) void this.move(); }, 8000);
  }
  private async move() {
    if (this.now.state !== 'ready') return; try { const m = await ask<Moves>('/now'); if (m.version !== this.version) return void this.load(); for (const [mint, cap] of Object.entries(m.caps)) { const c = this.cards.get(mint); if (c) this.cards.set(mint, { ...c, cap }); } this.now = { ...this.now, solUsd: m.solUsd, official: m.official ?? this.now.official, news: m.trades }; this.build(); } catch { /* the next try comes in a few seconds */ }
  }
  private async load() {
    try { const { center, keeper, coins, trades, version = '', ...s } = await ask<State>('/state'); this.version = version; this.cards = new Map(coins.map((c) => [c.mint, c])); for (const [mint, x] of this.mine) if (x.until < Date.now() || this.cards.has(mint)) this.mine.delete(mint); else this.cards.set(mint, x.card); this.now = { ...this.now, ...s, state: 'ready', center: center ?? '', sealed: keeper.sealed, news: trades }; this.tries = 0; this.build(); }
    catch { if (!this.cards.size) { this.now = { ...this.now, state: 'lost' }; this.shout(); } if (this.open) setTimeout(() => this.open && void this.load(), Math.min(15_000, 1500 * 2 ** this.tries++)); }
  }
  private connect() {
    if (!AWAKE) return this.poll();
    this.line?.close(); const line = new EventSource(`${API}/stream`); this.line = line;
    line.onopen = () => void this.load(); // whatever happened before the line was open
    line.onerror = () => { if (line.readyState === EventSource.CLOSED && this.line === line && this.open) setTimeout(() => { if (this.line === line && this.open) { void this.load(); this.connect(); } }, 4000); };
    const on = <T,>(kind: string, f: (v: T) => void) => line.addEventListener(kind, (e) => f(JSON.parse((e as MessageEvent<string>).data) as T)), card = (mint: string, v: Partial<Card>) => { const c = this.cards.get(mint); if (c) this.cards.set(mint, { ...c, ...v }); };
    // the one coin without a parent is the center. Pages that were open before it launched learn it here
    on<Card>('coin', (c) => { this.cards.set(c.mint, c); if (!this.now.center && !c.parent) this.now = { ...this.now, center: c.mint }; this.build(); }); on<Record<string, number>>('caps', (caps) => { for (const [m, cap] of Object.entries(caps)) card(m, { cap }); this.later(); });
    on<Record<string, { slices: number; average: number | null }>>('steps', (all) => { for (const [m, v] of Object.entries(all)) card(m, v); this.later(); });
    on<{ held?: Market['held'] }>('score', ({ held }) => { if (held) { this.now = { ...this.now, held }; this.later(); } });
    on<News>('trade', (n) => { this.now = { ...this.now, news: [n, ...this.now.news].slice(0, 60) }; this.later(); });
    on<{ coin: string; how: How; at: number; signature: string; usd: number }>('crossed', ({ coin, how, ...crossed }) => { card(coin, { who: 'ai', how, slices: 9, left: null, crossed }); this.build(); for (const f of this.ears) f(coin); });
    on<Entry>('entry', (x) => { if (this.now.log.some((e) => e.id === x.id)) return; if (x.kind === 'update') card(x.coin, { words: x.text }); this.now = { ...this.now, log: [x, ...this.now.log].slice(0, 200) }; this.build(); });
  }
  /** prices move many times a second, the words on the page don't have to */
  private later() { this.soon ||= window.setTimeout(() => { this.soon = 0; this.build(); }, 250); }
  private build() { this.now = { ...this.now, coins: new Map<string, Coin>([...this.cards.values()].map(({ mint, ticker, cap, picture, keeper, ...c }) => [mint, { ...c, id: mint, sign: `$${ticker}`, usd: cap === null ? null : cap * this.now.solUsd, picture: picture || undefined, keeper: keeper ?? undefined }])) }; this.shout(); }
  private shout() { for (const f of this.tell) f(); }
}
export const wire = new Wire();
const before = wire.now;
export const useMarket = () => useSyncExternalStore(wire.subscribe, wire.snapshot, () => before);

/** From the center out to this coin. */
export const wayTo = (m: Market, id: string): Coin[] => { const way: Coin[] = []; for (let c = m.coins.get(id); c && way.length < 9; c = c.parent ? m.coins.get(c.parent) : undefined) way.unshift(c); return way; };
export const signs = (m: Market, id: string) => ['SOL', ...wayTo(m, id).map((c) => c.sign)];

/** The score: all coins of both sides without the one in the middle, and how far apart the hands stand. 1 = no AI at all, 0 = AI runs more than humans, they touch. */
export function useScore(m: Market) {
  return useMemo(() => { const all = [...m.coins.values()].filter((c) => c.id !== m.center), human = all.filter((c) => c.who === 'human'), ai = all.filter((c) => c.who !== 'human'), sum = (l: Coin[]) => l.reduce((n, c) => n + (c.usd ?? 0), 0), h = sum(human), a = sum(ai); return { human, ai, humanUsd: h, aiUsd: a, apart: h + a ? Math.max(0, 1 - (a / (h + a)) * 2) : 1 }; }, [m.coins, m.center]);
}
/** People who asked their computer for less motion. */
export const calmly = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
