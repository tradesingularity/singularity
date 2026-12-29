import { PublicKey } from '@solana/web3.js';
import type { Connection, VersionedTransactionResponse } from '@solana/web3.js';
import { AccountLayout } from '@solana/spl-token';
import { KEEPER_START } from '../chain/config.ts';
import { readWorth } from '../chain/goal.ts';
import type { Worth } from '../chain/goal.ts';
import { parentKey } from '../chain/pool.ts';
import { ANY, arrived, balances, exist, isLive, readPrices, tradeFrom } from '../chain/read.ts';
import { POINTS } from '../chain/rules.ts';
import { ataOf } from '../chain/tx.ts';
import type { Door } from './door.ts';
import type { Card, Coin, Store } from './store.ts';

/** "look" means that all prices were just read. */
type Say = (kind: 'coin' | 'caps' | 'steps' | 'trade' | 'look', data: unknown) => void;
/** What a sealed wallet holds, in base units. */
export type Purse = { sol: string; parent: string };
const nap = (ms: number) => new Promise(done => setTimeout(done, ms)), AT_ONCE = 4, named = (c?: Card) => c && { name: c.name, ticker: c.ticker, chosen: c.chosen ?? undefined }, said = (x: unknown) => String((x as Error)?.message ?? x).slice(0, 160);

/** Reads the market from the chain. Prices of all coins come in one request, and only pools somebody traded in are looked at closer. */
export class Watch {
  /** when the prices were last read, and really came */
  seen = 0; readonly caps = new Map<string, number>(); private own = new Map<string, number>(); private stopped = false; private calls = { prices: 0, trades: 0 }; private opening = new Map<string, Promise<Coin | null>>(); private tries = new Map<string, number>(); private odd = new Map<string, number>(); private traded = new Set<string>();
  private c: Connection; private store: Store; private door: Door; private say: Say; private pause: number; private rest: () => number; private counted = new Map<string, number>();
  /** what SOL costs, and the time of the network in seconds */ solUsd = 0; now = 0; readonly purses = new Map<string, Purse>(); private worth = new Map<string, Worth>(); private shown = new Map<string, string>();
  /** rest: how much longer to wait between two looks right now, in ms. Every look costs something at a paid Solana line, and with no page open nobody sees the news anyway. */
  constructor(c: Connection, store: Store, door: Door, say: Say, pause = 1500, rest = () => 0) { this.c = c; this.store = store; this.door = door; this.say = say; this.pause = pause; this.rest = rest; }

  async run() { await Promise.all([this.loop('the market', this.pause, () => this.look(), 'prices'), this.loop('trades', this.pause, () => this.read(), 'trades'), this.loop('waiting launches', this.pause * 8, () => this.lost()), this.loop('the averages', this.pause * 3, () => this.averages()), this.loop('the sealed wallets', this.pause * 15, () => this.wallets()), this.loop('what the keeper sees', this.pause * 3, async () => { for (const mint of await this.door.look()) { const coin = this.store.coins.get(mint); if (coin) this.say('coin', coin); } })]); }
  /** call: which of the calls ends the pause early. One that comes during a step is not lost, the step then runs once more. */
  private async loop(what: string, pause: number, step: () => Promise<void>, call?: 'prices' | 'trades') { while (!this.stopped) { const heard = call && this.calls[call]; try { await step(); } catch (x) { if (!this.stopped) console.error(`Reading ${what} failed, trying again:`, said(x)); await nap(this.pause * 2); } for (let t = 0; t < pause + this.rest() && !this.stopped && !(call && this.calls[call] !== heard); t += 250) await nap(Math.min(250, pause)); } }
  /** Somebody just traded here, so look at the prices right away. */
  soon() { this.calls.prices++; }
  stop() { this.stopped = true; }

  async look() {
    const worth = new Map<string, number>();
    for (const [mint, price] of await readPrices(this.c, this.store.refs())) if (price) { if (price.capSol !== this.caps.get(mint)) { worth.set(mint, price.capSol); this.caps.set(mint, price.capSol); } if (price.inParent !== this.own.get(mint)) { this.traded.add(mint); this.own.set(mint, price.inParent); } }
    this.seen = Date.now(); if (this.traded.size) this.calls.trades++; if (worth.size) this.say('caps', Object.fromEntries(worth)); this.say('look', null);
  }
  /** What every coin was worth over the last ten minutes. Only for the pages: the keeper works it out itself and never asks us. */
  async averages() {
    const { coins } = this.store, { now, solUsd, worth } = await readWorth(this.c, this.store.refs(), mint => { const c = coins.get(mint); return c?.chosen && !c.crossed ? POINTS[c.chosen.point] : 0; }); this.now = now; this.solUsd = solUsd; this.worth = worth; const news: Record<string, { slices: number; average: number | null }> = {};
    for (const mint of worth.keys()) { const average = this.average(mint), slices = coins.get(mint)?.slices ?? 0, text = `${slices} ${average?.toPrecision(4)}`; if (this.shown.get(mint) !== text) { this.shown.set(mint, text); news[mint] = { slices, average }; } } if (Object.keys(news).length) this.say('steps', news);
  }
  /** The average in dollars. While a human has the coin it is the one that decides. */
  average(mint: string): number | null { const w = this.worth.get(mint), v = this.store.coins.get(mint)?.crossed ? w?.average : w?.counted; return v == null ? null : Math.round(v * 100) / 100; }
  /** What the sealed wallets hold. */
  async wallets(only?: string) {
    const coins = [...this.store.coins.values()].filter(c => c.ref.keeper && (!only || c.mint === only));
    for (let i = 0; i < coins.length; i += 33) {
      const part = coins.slice(i, i + 33), infos = await this.c.getMultipleAccountsInfo(part.flatMap(c => { const k = new PublicKey(c.ref.keeper!); return [k, ataOf(parentKey(c.ref), k)]; }), 'confirmed'), held = (n: number) => (infos[n] && infos[n].data.length >= AccountLayout.span ? String(AccountLayout.decode(infos[n].data).amount) : '0');
      part.forEach((c, n) => { const now: Purse = { sol: String(infos[n * 2]?.lamports ?? 0), parent: held(n * 2 + 1) }, old = this.purses.get(c.mint); this.purses.set(c.mint, now); if (old && JSON.stringify(old) !== JSON.stringify(now)) this.say('coin', c); });
    }
  }
  /** Who traded, in the pools whose price moved. On its own, because in a rush there is much to read, and the prices must not wait for it. */
  private async read() {
    let error: unknown; for (const mint of this.traded) { this.traded.delete(mint); try { await this.trades(this.store.coins.get(mint)!); } catch (x) { error = x; this.traded.add(mint); break; } }
    if (error) throw error;
  }

  /** Every new transaction of one pool, oldest first. */
  private async trades(coin: Coin) {
    const pool = coin.ref.pool, until = this.store.last(pool) ?? undefined, list = [];
    for (let before: string | undefined; ;) { const page = await this.c.getSignaturesForAddress(new PublicKey(pool), { until, before, limit: 200 }, 'confirmed'); list.push(...page); if (page.length < 200) break; before = page.at(-1)!.signature; }
    const news = list.reverse(), ahead = new Map<string, Promise<VersionedTransactionResponse>>();
    for (const [i, { signature, err }] of news.entries()) {
      for (const n of news.slice(i, i + AT_ONCE)) if (!n.err && !ahead.has(n.signature) && !this.store.tradeOf(n.signature)) { const p = this.fetch(n.signature); p.catch(() => {}); ahead.set(n.signature, p); }
      if (!err && ahead.has(signature)) try { await this.signature(signature, ahead.get(signature)); this.tries.delete(signature); } catch (x) { const n = (this.tries.get(signature) ?? 0) + 1; this.tries.set(signature, n); if (n < 5) throw x; this.tries.delete(signature); console.error('Skipped a transaction that cannot be read:', signature); }
      this.store.saw(pool, signature); ahead.delete(signature);
    }
  }

  private async fetch(signature: string): Promise<VersionedTransactionResponse> {
    for (let i = 0; ; i++) { const tx = await this.c.getTransaction(signature, ANY); if (tx) return tx; if (i > 5) throw new Error('A transaction could not be read'); await nap(400); }
  }
  /** One transaction. Also called right after somebody trades here, so nobody waits for the next look around. */
  async signature(signature: string, read = this.fetch(signature)): Promise<boolean> {
    const tx = await read;
    // a launch we know of: list the coin first, or its first buy would look like a buy of the coin it is paired with
    const keys = new Set(tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses }).keySegments().flat().map(String));
    for (const ref of this.store.waiting()) if (keys.has(ref.pool) && !this.store.coins.has(ref.mint)) await this.open(ref.mint);
    this.balances(tx); const t = tradeFrom(tx, this.store.refs()), at = (tx.blockTime ?? Math.floor(Date.now() / 1000)) * 1000;
    if (!t || !this.store.trade(signature, t, at)) return false;
    // how big it is, compared with what the coin is worth
    const cap = this.caps.get(t.coin) ?? 40, strength = Math.min(1, Math.sqrt((4 * Number(t.solAmount)) / 1e9 / cap));
    this.say('trade', { signature, coin: t.coin, trader: t.trader, side: t.side, sol: t.solAmount, tokens: t.tokenAmount, touched: t.touched, strength: Math.round(strength * 1000) / 1000, at });
    return true;
  }
  /** Who holds how much now, for every wallet this transaction touched. */
  private balances(tx: VersionedTransactionResponse) {
    const pools = new Set(this.store.refs().map(ref => ref.pool)), now = new Map<string, bigint>();
    for (const b of tx.meta?.preTokenBalances ?? []) if (b.owner) now.set(`${b.mint} ${b.owner}`, 0n);
    const after = new Map<string, bigint>(); for (const b of tx.meta?.postTokenBalances ?? []) if (b.owner) { const k = `${b.mint} ${b.owner}`; after.set(k, (after.get(k) ?? 0n) + BigInt(b.uiTokenAmount.amount)); }
    for (const [k, amount] of new Map([...now, ...after])) { const [mint, owner] = k.split(' '); if (this.store.coins.has(mint) && !pools.has(owner)) this.store.hold(mint, owner, amount, tx.slot); }
  }
  /** Coins also move from wallet to wallet without a trade. When somebody looks at a coin, its biggest holders are counted again, at most every 45 seconds. */
  async recount(mint: string) {
    const list = this.store.holders(mint, 99); if (!list.length || Date.now() - (this.counted.get(mint) ?? 0) < 45_000) return; this.counted.set(mint, Date.now());
    const { amounts, slot } = await balances(this.c, list.map(h => ({ mint, owner: h.owner }))); list.forEach((h, i) => { if (BigInt(h.amount) !== amounts[i]) this.store.hold(mint, h.owner, amounts[i], slot); });
  }

  /** Lists a coin once its pool is really open and its supply is locked in it. */
  open(mint: string): Promise<Coin | null> {
    const busy = this.opening.get(mint); if (busy) return busy; const p = this.list(mint).finally(() => this.opening.delete(mint)); this.opening.set(mint, p); return p;
  }
  private async list(mint: string): Promise<Coin | null> {
    const known = this.store.coins.get(mint); if (known) return known; let ref = null; const plans = this.store.prepared(mint), refs = plans.map(p => p.ref), here = await arrived(this.c, refs); for (const x of refs.filter((_, i) => here[i])) if (await isLive(this.c, x, named(plans[0].card))) { ref = x; break; }
    if (!ref || (ref.parent === null ? this.store.center() : !this.store.coins.has(ref.parent))) return null; // there is one center, and nothing hangs in the air
    // without its SOL the sealed wallet could not even pay for the takeover
    if (ref.keeper && ((await this.c.getAccountInfo(new PublicKey(ref.keeper), 'confirmed'))?.lamports ?? 0) < Number(KEEPER_START)) return null;
    const at = Math.max(this.now * 1000, Date.now()), coin = this.store.open(ref, at)!, price = (await readPrices(this.c, this.store.route(mint).map(c => c.ref)).catch(() => null))?.get(mint);
    if (price) this.caps.set(mint, price.capSol); if (coin.parent && this.store.coins.get(coin.parent)?.ref.keeper === coin.launcher) this.store.cross(mint, { how: 'born', at, signature: '', usd: Math.round((price?.capSol ?? 0) * this.solUsd) }); await this.wallets(mint).catch(() => {});
    this.say('coin', coin); this.soon(); /* its first buy moved the ones it is paired with */ await this.trades(coin).catch(() => { this.traded.add(mint); }); return coin;
  }
  /** Launches whose page was closed before we heard that they worked. */
  private async lost() {
    const unsure = this.store.unsure(); if (unsure.length) (await exist(this.c, unsure.map(mint => new PublicKey(mint)))).forEach((there, i) => there && this.store.made(unsure[i]));
    const refs = this.store.waiting(); if (!refs.length) return; const here = await arrived(this.c, refs);
    for (const [i, ref] of refs.entries()) if (here[i] && !(await this.open(ref.mint)) && !(await isLive(this.c, ref, named(this.store.prepared(ref.mint)[0]?.card)))) {
      // one answer can come from a computer that is behind, so nothing is thrown away before it was wrong for a minute
      const since = this.odd.get(ref.position); if (!since) this.odd.set(ref.position, Date.now()); else if (Date.now() - since > 60_000) { this.odd.delete(ref.position); this.store.forget(ref.mint, ref.position); console.error('A launch arrived changed and will not be listed:', ref.mint); }
    }
  }
}
