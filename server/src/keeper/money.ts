import { PublicKey } from '@solana/web3.js';
import { AccountLayout } from '@solana/spl-token';
import { DECIMALS, KEEPER_START } from '../chain/config.ts';
import { costSteps, missing, payoutSteps, readPurse, worthOf } from '../chain/fees.ts';
import type { Purse } from '../chain/fees.ts';
import { loadRoute } from '../chain/pool.ts';
import { THOUGHTS_A_DAY, THOUGHT_USD } from '../chain/rules.ts';
import { buildTrade, poolPrices } from '../chain/trade.ts';
import { ataOf, coinAccount } from '../chain/tx.ts';
import { STEP, Unsure, passOf } from './hands.ts';
import { earns, isAi, said, share, solText } from './known.ts';
import type { Known, Shared } from './known.ts';

const DAY = 86_400, PAY_UNITS = 300_000;
/** Network fees for 30 days, if every single thought cost something. */
export const MONTH = STEP * 1440n;
/** A sale brings at least this part of what the average of the last ten minutes says, or it doesn't happen. Pool fees and the price it moves itself are in it. */
const FAIR = 0.75;
/** What always stays, in lamports. While a human has the coin: the three marks on the chain, the AI's first account, the payouts around them, and what an AI always keeps. LATER is that last part: enough to sell some of its coins for new SOL, which needs a place on Solana for a moment. */
const RESERVE = 9_000_000n, LATER = 2_500_000n;
/** The last payout before a rule changes may take this much out of the reserve. It must not fail because of a few network fees. */
const LAST = 500_000n;
/** Who closed his account gets it opened again only when his part is worth this many times what that costs. Otherwise he could close it again and again, and keep what it cost. */
const REOPEN = 10n;
/** Paying out more than once a day has to bring at least this many times what the network takes for it, about 0.01 SOL. */
const WORTH_IT = 400n;

/** Splitting the fees, and what the AI pays itself. No amount and no address in here ever comes from a text. */
export class Money {
  private s: Shared; /** payments for thoughts nobody could confirm yet */ private late = new Map<Known, Unsure>(); constructor(s: Shared) { this.s = s; }
  look(k: Known): Promise<Purse> { return readPurse(this.s.both, this.s.route(k.ref), k.pair.publicKey, k.launcher); }
  /** What waits in the pool and in the till, in lamports. */
  waiting(k: Known, p: Purse) { return worthOf(p.prices, k.ref, 0n, p.till + p.waiting.parent); }

  /** What a payout would cost right now, and what stays for others. left: null when it is not possible or not worth it. */
  async plan(k: Known, p: Purse, now = false): Promise<{ worth: bigint; open: bigint; left: bigint | null }> {
    const rule = share(k), worth = this.waiting(k, p), rent = BigInt(await this.s.hands.rent()), open = rent * BigInt(missing(p, rule)), cost = STEP + open, left = p.sol - cost - (isAi(k) ? LATER : RESERVE), closed = !!rule.human && !p.has.human && (worth * BigInt(rule.human)) / 100n < rent * REOPEN;
    return { worth, open, left: !(p.till + p.waiting.parent) || worth <= cost || left < (now ? -LAST : 0n) || closed ? null : left };
  }
  /**
   * One payout after the rule of this moment. now: everything that is worth more than it costs, because the rule is about to change or the AI wants it. Otherwise once a day, or as soon as a lot has come together.
   * The emptier the wallet of the coin, the more has to come together. So it never runs out before a takeover.
   */
  async pay(k: Known, o: { now?: boolean; why?: string; id?: string } = {}): Promise<string | null> {
    const p = await this.look(k), rule = share(k), { worth, open, left } = await this.plan(k, p, o.now); if (left === null) return null; if (!o.now && this.s.now() - k.paid < DAY && worth < ((STEP * WORTH_IT + open * 5n) * KEEPER_START) / (left + 1n)) return null;
    const { steps, parts } = await payoutSteps(k.ref, k.pair.publicKey, k.launcher, rule, p, await this.s.hands.rent(165)), signature = await this.s.hands.send(k.pair, passOf(k, this.s.route(k.ref)), steps, { tables: p.tables, units: PAY_UNITS });
    const to = [parts.human && `${rule.human}% to the human`, parts.ai && `${rule.ai}% to the AI`, `${rule.singularity}% to Singularity`].filter(Boolean).join(', '); k.paid = this.s.now();
    this.s.tell(k, { id: o.id ?? `collect-${signature.slice(0, 24)}`, at: (await this.s.hands.time(signature)) || this.s.now() * 1000, kind: 'collect', text: `Collected ${solText(worth)} SOL worth of fees: ${to}.`, why: o.why ?? 'This happens at least once a day, by a fixed rule.', signature });
    // an AI that earns looks after the network fees. Its money is there now, so this is the moment
    if (earns(k)) await this.fill(k, isAi(k) ? MONTH : RESERVE + LATER).catch(x => console.error(`keeper: ${k.ref.mint}: no SOL for network fees yet:`, said(x))); return signature;
  }

  /** An AI whose SOL gets low sells some coins of its own for new SOL. */
  async keep(k: Known): Promise<void> { const p = await this.look(k); if (p.mine && p.sol < LATER * 2n) await this.fill(k, MONTH); }
  /** What a day of thoughts costs right now, in base units of the parent coin. By the average of ten minutes, so nobody can move it with one trade. null when that is unknown. */
  price(k: Known): bigint | null { const worth = k.ref.parent && this.s.worth(k.ref.parent); return worth ? BigInt(Math.ceil((THOUGHT_USD * THOUGHTS_A_DAY * 10 ** DECIMALS) / (worth / 1e9))) : null; }
  /** Pays for one more day of thoughts. false when it can't. */
  async costs(k: Known, why: string): Promise<boolean> {
    const late = this.late.get(k); if (late) { const it = await this.s.hands.landed(late); if (it === null) return false; this.late.delete(k); if (it) { this.paid(k, why, late.signature, (await this.s.hands.time(late.signature)) || this.s.now() * 1000, null); return true; } }
    const price = this.price(k), p = await this.look(k); if (!price || p.mine < price || p.sol < STEP + BigInt(p.has.house ? 0 : await this.s.hands.rent()) + LATER) return false;
    const signature = await this.s.hands.send(k.pair, passOf(k, this.s.route(k.ref)), costSteps(k.ref, k.pair.publicKey, price, THOUGHTS_A_DAY, p.has.house), { tables: p.tables, units: 80_000 }).catch(x => { if (x instanceof Unsure) this.late.set(k, x); throw x; });
    this.paid(k, why, signature, (await this.s.hands.time(signature)) || this.s.now() * 1000, `${solText(worthOf(p.prices, k.ref, 0n, price))} SOL`); return true;
  }
  private paid(k: Known, why: string, signature: string, at: number, cost: string | null) {
    k.credit += THOUGHTS_A_DAY; k.resting = false; this.s.tell(k, { id: `costs-${k.ref.mint.slice(0, 16)}-u${k.credit}-t${k.used}-0`, at, kind: 'costs', text: `Paid for ${THOUGHTS_A_DAY} thoughts, which is one day.`, why, ...(cost && { cost }), signature });
  }

  /** Sells some of the AI's own parent coins for SOL, back into the same wallet, until it can pay `need` lamports. It never sells its own coin, and never money that still waits to be split. */
  async fill(k: Known, need: bigint): Promise<void> {
    const me = k.pair.publicKey, route = this.s.route(k.ref).slice(0, -1), { pools, extra } = await loadRoute(this.s.both, route, [me, ataOf(new PublicKey(k.ref.parent!), me)]), have = BigInt(extra[0]?.lamports ?? 0); if (have >= need) return;
    const held = coinAccount(extra[1]) ? AccountLayout.decode(extra[1]!.data).amount : 0n, price = poolPrices(pools).at(-1)!, wanted = BigInt(Math.ceil((Number(need - have) / 1e9 / price) * 1.08 * 10 ** DECIMALS)), amount = wanted > held ? held : wanted; if (!amount) return;
    const t = await buildTrade(this.s.both, { payer: me.toBase58(), route, side: 'sell', amount, slippageBps: 300 }), worth = this.s.worth(k.ref.parent!), sol = this.s.solUsd();
    // the way there was read from one connection. What it brings is checked against the average both agree on
    if (!worth || !sol || Number(t.minOut) < ((Number(amount) / 10 ** DECIMALS) * (worth / 1e9) * 1e9 * FAIR) / sol) throw new Error('This sale would bring far less than the average price says.'); await this.s.hands.carry(k.pair, passOf(k, this.s.route(k.ref)), t.transaction, t.lastValidBlockHeight);
  }
}
