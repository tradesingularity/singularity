import type { Connection } from '@solana/web3.js';
import { START_CAP_SOL } from '../chain/config.ts';
import type { Entry } from '../chain/entry.ts';
import { launchCost } from '../chain/launch.ts';
import { EARNS, MINUTES, POINTS, shareOf, stepsTo } from '../chain/rules.ts';
import { add } from './chart.ts';
import type { Point } from './chart.ts';
import type { Door } from './door.ts';
import type { Coin, Store } from './store.ts';
import type { Watch } from './watch.ts';

const round = (n: number) => Math.round(n * 100) / 100, HOUR = 3_600_000;
/** What the pages get to see, in the shapes of docs/TAKEOVER.md. */
export class View {
  private o: { connection: Connection; store: Store; watch: Watch; door: Door; url: string; fake: boolean }; private charts: Map<string, Point[]>; private cost: { p: Promise<number>; until: number } | null = null; private lastCost = 0; private told = '';
  constructor(o: View['o']) { this.o = o; this.charts = new Map(o.store.charts()); }

  /** The time of the network in ms. On the practice market it runs ahead of this computer. */
  time() { return Math.max(this.o.watch.now * 1000, this.o.fake ? 0 : Date.now()) || Date.now(); }
  /** What a new coin is worth, in dollars. */
  startUsd() { return round(START_CAP_SOL * this.o.watch.solUsd); }
  /** Launched by the AI of the coin it is paired with. */
  born(c: Coin) { return !!c.parent && this.o.store.coins.get(c.parent)?.ref.keeper === c.launcher; }
  who(c: Coin): 'human' | 'ai' | 'born' { return c.crossed?.how === 'born' ? 'born' : c.crossed ? 'ai' : 'human'; }
  /** The takeover point in dollars. 0 when there is none, or when it was at the launch. */
  point(c: Coin) { return !c.chosen || c.crossed?.how === 'born' ? 0 : POINTS[c.chosen.point]; }

  card(c: Coin) {
    const { store, watch, door } = this.o, now = door.coins[c.mint], ai = c.crossed !== null, center = c.parent === null, point = this.point(c), hours = c.chosen?.silent ?? 0, how = c.crossed?.how ?? null, purse = watch.purses.get(c.mint);
    return {
      mint: c.mint, parent: c.parent, name: c.name, ticker: c.ticker, picture: c.picture ? `${this.o.url}/i/${c.picture}` : '', about: c.about, x: c.x, site: c.site, cap: watch.caps.get(c.mint) ?? null, launcher: c.launcher, keeper: c.ref.keeper, at: c.at,
      who: this.who(c), how, crossed: c.crossed && { at: c.crossed.at, signature: c.crossed.signature, usd: c.crossed.usd }, slices: c.slices, average: watch.average(c.mint), point, steps: stepsTo(point, this.startUsd()).map(round),
      mission: c.chosen?.mission ?? '', silent: hours, seen: center ? 0 : Math.max(c.at, now?.seen ?? 0, store.signOf(c.launcher)), left: ai || center ? null : now?.left ?? hours * 3600,
      share: center ? { human: 100, ai: 0, singularity: 0 } : shareOf({ how, slices: c.slices, ended: c.sold }), sold: c.sold, purse: purse && (ai || c.slices >= EARNS) ? { sol: purse.sol, parent: purse.parent } : null, mind: now?.mind ?? 'off', words: c.words,
    };
  }

  /** What all coins of each side are worth, without the one in the middle, and what the AIs hold of that one. */
  score() {
    const { store, watch } = this.o, center = store.center(), sum = { human: 0, ai: 0 }; let units = 0n;
    for (const c of store.coins.values()) { if (c === center) continue; sum[c.crossed ? 'ai' : 'human'] += (watch.caps.get(c.mint) ?? 0) * watch.solUsd; if (c.parent === center?.mint) units += BigInt(watch.purses.get(c.mint)?.parent ?? 0); }
    return { human: round(sum.human), ai: round(sum.ai), held: { units: units.toString(), usd: round((Number(units) / 1e15) * (center ? watch.caps.get(center.mint) ?? 0 : 0) * watch.solUsd) } };
  }
  /** The score, when it is another one than last time. */
  news() { const s = this.score(), text = JSON.stringify([Math.round(s.human), Math.round(s.ai), s.held]); return text === this.told ? null : ((this.told = text), s); }

  /** Everything a launch costs without the first buy. The rent on Solana hardly ever changes, so it is asked every ten minutes. */
  private launchSol(): Promise<number> { if (!this.cost || this.cost.until < Date.now()) { const mine = this.cost = { until: Date.now() + 600_000, p: launchCost(this.o.connection, this.o.store.center()?.ref ?? null).then(c => (this.lastCost = Number(c)), () => { mine.until = Date.now() + 3000; return this.lastCost; }) }; } return this.cost.p; }
  async state() {
    const { store, watch, door } = this.o, [p, launchSol] = await Promise.all([door.proof(), this.launchSol()]), { human, ai, held } = this.score(), log: Entry[] = store.log(null, 60);
    return { fake: this.o.fake, center: store.center()?.mint ?? null, solUsd: watch.solUsd, startUsd: this.startUsd(), launchSol, minutes: MINUTES, points: { early: POINTS.early, graduation: POINTS.graduation }, now: this.time(), keeper: { sealed: p?.sealed ?? 'practice', code: p?.code ?? '', model: p?.model ?? '' }, score: { human, ai }, held, coins: [...store.coins.values()].map(c => this.card(c)), trades: store.trades(null, 20), log };
  }
  coin(c: Coin) { const { store } = this.o; return { trades: store.trades(c.mint, 40), count: store.count(c.mint), holders: store.holders(c.mint, 20), people: store.people(c.mint), day: { trades: store.since(c.mint, this.time() - 24 * HOUR) } }; }

  chart(mint: string) { return this.charts.get(mint) ?? []; }
  /** Called with every trade and every look at the pools. */
  draw(mints: Iterable<string>) {
    const { watch, store } = this.o, at = this.time(); if (!watch.solUsd) return;
    for (const mint of mints) { const cap = watch.caps.get(mint); if (cap === undefined || !store.coins.has(mint)) continue; let list = this.charts.get(mint); if (!list) this.charts.set(mint, (list = [])); if (add(list, at, cap * watch.solUsd)) store.chart(mint, list); }
  }
}
