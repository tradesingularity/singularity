import { PublicKey } from '@solana/web3.js';
import { AccountLayout } from '@solana/spl-token';
import { MAX_POOLS } from '../chain/config.ts';
import { fileOf, sealPlan } from '../chain/entry.ts';
import type { Entry } from '../chain/entry.ts';
import type { Purse } from '../chain/fees.ts';
import { coinText } from '../chain/input.ts';
import { buildLaunch, resumeLaunch } from '../chain/launch.ts';
import type { Launch } from '../chain/launch.ts';
import { poolAddresses } from '../chain/pool.ts';
import { exist, isLive, nameOf } from '../chain/read.ts';
import { BORN } from '../chain/rules.ts';
import { passOf } from './hands.ts';
import type { Known, Shared } from './known.ts';
import { MONTH } from './money.ts';
import type { Money } from './money.ts';

const WEEK = 7 * 86_400;
/** A launch costs less than this, in lamports, or it does not happen. */
export const LAUNCH = 260_000_000n;

/** The next coin of an AI. Its key comes from the same place as all others, so a keeper that stopped halfway finds its launch again. */
export class Child {
  private s: Shared; private money: Money; private tries = new Map<string, number>(); private born = new Map<string, number>();
  constructor(s: Shared, money: Money) { this.s = s; this.money = money; }
  private key(k: Known, n: number) { return this.s.sealer.key(`singularity/child/${k.ref.mint}/${n}`); }
  private async sealed(mint: PublicKey) { return (await this.s.sealer.key(`singularity/coin/${mint.toBase58()}`)).publicKey; }

  /** When a coin was opened: the first thing that ever happened to its sealed wallet is the start money from its launch. The pool itself has no such date. Unknown counts as now, so nothing is launched too early. */
  private async openedAt(mint: PublicKey): Promise<number> {
    const id = mint.toBase58(), known = this.born.get(id); if (known) return known; const wallet = await this.sealed(mint); let last: number | null = null;
    for (let before: string | undefined; ; ) { const page = await this.s.a.getSignaturesForAddress(wallet, { before, limit: 1000 }, 'confirmed'); last = page.at(-1)?.blockTime ?? last; if (page.length < 1000) break; before = page.at(-1)!.signature; } if (last) this.born.set(id, last); return last ?? this.s.now();
  }
  /** How many coins it has launched, and what is known about the last one. */
  private async all(k: Known): Promise<{ count: number; last: { mint: PublicKey; at: number; open: boolean } | null }> {
    let count = this.tries.get(k.ref.mint) ?? 0; for (; ;) { const [there] = await exist(this.s.both, [(await this.key(k, count)).publicKey]); if (!there) break; count++; } if (!count) return { count, last: null }; this.tries.set(k.ref.mint, count);
    const mint = (await this.key(k, count - 1)).publicKey, { vaultCoin } = poolAddresses(mint, new PublicKey(k.ref.mint), { tickLower: 0, tickUpper: 0 }), [v] = await this.s.both.getMultipleAccountsInfo([vaultCoin], 'confirmed'), open = !!v && AccountLayout.decode(v.data).amount > 0n;
    return { count, last: { mint, at: open ? await this.openedAt(mint) : this.s.now(), open } };
  }
  /** Once a week at most, only when the last one is open, and only when enough for a month stays. */
  async may(k: Known, p: Purse): Promise<boolean> {
    if (this.s.route(k.ref).length >= MAX_POOLS) return false; const all = p.sol + BigInt(Math.floor((Number(p.mine) / 1e6) * (p.prices.at(-2) ?? 0) * 0.9 * 1e9)); if (all < LAUNCH + MONTH) return false;
    const { last } = await this.all(k); return !last || (last.open && this.s.now() - last.at >= WEEK);
  }

  async launch(k: Known, o: { name: string; ticker: string; about: string }): Promise<{ signature: string; at: number; cost: string }> {
    const text = coinText(o), { count, last } = await this.all(k); if (last && (!last.open || this.s.now() - last.at < WEEK)) throw new Error('It launched a coin less than a week ago.');
    await this.money.fill(k, LAUNCH + MONTH); const mint = await this.key(k, count), route = this.s.route(k.ref);
    const l = await buildLaunch(this.s.both, { payer: k.pair.publicKey.toBase58(), keeper: (await this.sealed(mint.publicKey)).toBase58(), name: text.name, ticker: text.ticker, uri: `${this.s.pages}/m/${fileOf(mint.publicKey.toBase58())}`, parent: k.ref, route, firstBuySol: '0', mint, ...BORN }), cost = BigInt(Math.ceil(Number(l.costSol) * 1e9));
    if (cost > LAUNCH) throw new Error(`This launch would cost ${l.costSol} SOL.`); const have = await this.s.both.getAccountInfo(k.pair.publicKey); if (BigInt(have?.lamports ?? 0) < cost + MONTH) throw new Error('Too little would be left for a month of network fees.');
    return { ...(await this.open(k, l, text)), cost: `${(+l.costSol).toFixed(3)} SOL` };
  }
  /** The market hears of it first and lists it as soon as it is really open, whatever happens to this program in between. */
  private async open(k: Known, l: Launch, text: { name: string; ticker: string; about: string }) {
    const mint = new PublicKey(l.coin.mint), pass = passOf(k, this.s.route(k.ref), { mint, keeper: await this.sealed(mint) }); await this.s.market.plan(sealPlan(k.pair, { by: k.ref.mint, ref: l.coin, ...text })); let signature = '';
    for (const [i, t] of l.transactions.entries()) { if (i && i === l.transactions.length - 1) await this.s.hands.slots(); signature = await this.s.hands.carry(k.pair, pass, t, l.lastValidBlockHeight, l.keys); }
    if (!(await isLive(this.s.both, l.coin))) throw new Error('The new coin is not open.'); this.tries.delete(k.ref.mint); return { signature, at: (await this.s.hands.time(signature)) || this.s.now() * 1000 };
  }
  /** A launch that stopped halfway goes on, and one that nobody wrote down gets its line. */
  async finish(k: Known, log: Entry[]): Promise<void> {
    const { last } = await this.all(k); if (!last) return; const text = nameOf((await this.s.both.getAccountInfo(last.mint))!, last.mint); if (!text) return;
    if (!last.open) { const l = await resumeLaunch(this.s.both, { payer: k.pair.publicKey.toBase58(), keeper: (await this.sealed(last.mint)).toBase58(), mint: last.mint.toBase58(), parent: k.ref, route: this.s.route(k.ref), firstBuySol: '0', ...BORN }); await this.open(k, l, { name: text.name, ticker: text.ticker, about: '' }); }
    const named = `Launched $${text.ticker},`; if ([...log, ...this.s.market.waiting(k.ref.mint)].some(e => e.kind === 'launch' && (e.text.startsWith(named) || e.at >= last.at * 1000 - 60_000))) return;
    this.s.tell(k, { id: `launch-${last.mint.toBase58().slice(0, 24)}`, at: last.at * 1000, kind: 'launch', text: `${named} a new coin paired with this one.`, why: 'The program was interrupted during this launch and finished it afterwards.', signature: null });
  }
}
