import type { Question, Kind } from '../chain/entry.ts';
import type { Purse } from '../chain/fees.ts';
import { Child } from './child.ts';
import { alone, isAi, pointOf, said, share, solText, speaks } from './known.ts';
import type { Known, Shared } from './known.ts';
import { decide } from './mind.ts';
import type { Facts, Mind } from './mind.ts';
import type { Money } from './money.ts';
import { possible } from './tools.ts';
import type { Call, Now } from './tools.ts';
import { quoted } from './words.ts';

/** A coin's AI thinks this often, in seconds. */
export const EVERY = 30 * 60;
/** Lines that are not from the mind itself. */
const FIXED: Kind[] = ['launch-born', 'step', 'crossed', 'sold', 'rest'];

/** What the AI of a coin does: it thinks, uses its tools, pays for its thoughts and rests when it can't. */
export class Life {
  private s: Shared; private money: Money; private mind: Mind; private patience: number; private child: Child;
  constructor(s: Shared, money: Money, mind: Mind, patience: number) { this.s = s; this.money = money; this.mind = mind; this.patience = patience; this.child = new Child(s, money); }

  async tend(k: Known): Promise<void> {
    const { now } = this.s; if (!speaks(k) || !now() || (k.asked !== null && now() - k.asked < EVERY)) return;
    // a launch that can't go on right now, because the price moved, must not keep it from everything else
    if (isAi(k)) await alone(k, async () => this.child.finish(k, await this.s.market.lines(k.ref.mint, k.pair.publicKey))).catch(x => console.error(`keeper: ${k.ref.mint}: its launch can’t go on yet:`, said(x)));
    if (isAi(k)) await alone(k, () => this.money.keep(k)).catch(x => console.error(`keeper: ${k.ref.mint}: no SOL for network fees yet:`, said(x)));
    // first the money for this thought. An AI that can't pay rests, and looks again half an hour later
    if (k.used >= k.credit && !(await this.afford(k))) { k.asked = now(); if (!k.resting) { k.resting = true; this.s.tell(k, { id: `rest-${k.ref.mint.slice(0, 16)}-t${k.used}`, at: now() * 1000, kind: 'rest', text: 'It rests. There is not enough money for its next thought yet.', why: '', signature: null }); } return; }
    k.resting = false; const { how } = k, fees = JSON.stringify(share(k)), same = () => k.how === how && JSON.stringify(share(k)) === fees, { facts, can } = await this.look(k), n = ++k.used, calls = await decide(this.mind, facts, possible(can), can, this.patience, k.ref.mint);
    // the coin went to its AI during this thought, or its fees are split in another way now. What it decided was about a situation that is over, so it thinks again
    if (!same()) return;
    // an answer that can't be used gets one more try right away. It is a thought like every other and costs the same
    if (!calls.length && (k.voids = (k.voids ?? 0) + 1) < 2) return; k.voids = 0; k.asked = now();
    if (!calls.length) return this.line(k, n, 0, 'wait', 'Waited, because the answer of the AI could not be used.', ''); for (const [i, c] of calls.entries()) await alone(k, async () => { if (same()) await this.act(k, c, n, i); });
  }
  private afford(k: Known): Promise<boolean> {
    return alone(k, async () => { const why = 'Its free or paid thoughts were used up.'; if (await this.money.costs(k, why)) return true; if (!isAi(k)) return false; await this.money.pay(k, { now: true, why: 'It needs money for its next thoughts.' }); return this.money.costs(k, why); }).catch(x => { console.error(`keeper: ${k.ref.mint}: paying for a thought:`, said(x)); return false; });
  }

  /** What is possible right now. Read again right before anything is done. */
  private async state(k: Known, questions: Question[]): Promise<{ can: Now; p: Purse }> {
    const p = await this.money.look(k), price = this.money.price(k), waits = this.money.waiting(k, p);
    return { p, can: { ai: isAi(k), slices: k.slices, questions: questions.map(q => q.id), canPay: !!price && p.mine >= price && p.sol > 3_000_000n && k.credit - k.used < 96, canCollect: waits > 10_000_000n && (await this.money.plan(k, p)).left !== null, canLaunch: isAi(k) && (await this.child.may(k, p)) } };
  }
  private async look(k: Known): Promise<{ facts: Facts; can: Now }> {
    const [lines, questions, day] = await Promise.all([this.s.market.lines(k.ref.mint, k.pair.publicKey), this.s.market.questions(k.ref.mint).catch(() => []), this.s.market.day(k.ref.mint)]), { can, p } = await this.state(k, questions), units = (n: bigint, d: number) => Number(n) / 10 ** d, ago = (at: number) => Math.round((this.s.now() - at) / 360) / 10;
    return { can, facts: {
      coin: { ticker: /^[A-Z0-9]{1,11}$/.test(k.ticker) ? k.ticker : 'COIN', paired: this.s.ticker(k.ref.parent) }, incharge: isAi(k) ? 'you' : 'its human', how: k.how, slices: k.slices, averageUsd: k.average, takeoverUsd: pointOf(k), hoursSinceTakeover: k.since === null ? null : ago(k.since), day,
      wallet: { sol: units(p.sol, 9), parentCoins: units(p.mine, 6), waitingFeesSol: units(this.money.waiting(k, p), 9) }, fees: share(k), thoughtsLeft: k.credit - k.used, lastLines: lines.filter(e => !FIXED.includes(e.kind)).filter((e, i, all) => i < 12 || all.findIndex(x => x.kind === e.kind) === i).map(e => ({ hoursAgo: ago(e.at / 1000), kind: e.kind, text: quoted(e.text, 280) })),
      quoted: { name: k.name, description: k.about, mission: k.chosen.mission, questions: questions.map(q => ({ id: q.id, text: quoted(q.text, 200) })) },
    } };
  }

  /** The number of the thought is in the name of every line. So a keeper that starts from nothing knows how many there were. */
  private line(k: Known, n: number, i: number, kind: Kind, text: string, why: string, o: { signature?: string; at?: number; cost?: string; about?: string; to?: string } = {}) {
    const { signature = null, at = this.s.now() * 1000, cost, ...more } = o; this.s.tell(k, { id: `${kind}-${k.ref.mint.slice(0, 16)}-t${n}-${i}`, at, kind, text, why, signature, cost }, more);
  }
  private async act(k: Known, c: Call, n: number, i: number): Promise<void> {
    const id = `${c.tool}-${k.ref.mint.slice(0, 16)}-t${n}-${i}`;
    try {
      if (c.tool === 'update') return this.line(k, n, i, 'update', c.text, c.why); if (c.tool === 'answer') return this.line(k, n, i, 'answer', c.text, c.why, { to: c.to }); if (c.tool === 'wait') return this.line(k, n, i, 'wait', 'Decided to wait.', c.why);
      if (c.tool === 'page') { if (!isAi(k)) return; k.about = c.text; return this.line(k, n, i, 'page', `Changed the description to: “${c.text}”`, c.why, { about: c.text }); }
      const { can, p } = await this.state(k, []); // some time went by while it was thinking, so everything about money is looked at again
      if (c.tool === 'costs') { if (can.canPay && (await this.money.costs(k, c.why))) return; }
      if (c.tool === 'collect' && can.ai && can.canCollect) { if (await this.money.pay(k, { now: true, why: c.why, id })) return; }
      if (c.tool === 'launch' && can.ai && can.canLaunch) { const s = await this.child.launch(k, { name: c.name, ticker: c.ticker, about: c.text }); return this.line(k, n, i, 'launch', `Launched $${c.ticker}, a new coin paired with this one.`, c.why, s); }
      this.line(k, n, i, 'wait', `Wanted to use “${c.tool}”, but it was not possible any more. The pool holds ${solText(this.money.waiting(k, p))} SOL worth of fees.`, c.why);
    } catch (x) { console.error(`keeper: ${k.ref.mint}: ${c.tool}:`, said(x)); this.line(k, n, i, 'wait', { collect: 'Tried to collect the fees, but it did not go through.', costs: 'Tried to pay for its thoughts, but it did not go through.', launch: 'Tried to launch a coin, but it did not go through.' }[c.tool as 'collect'] ?? 'Tried something, but it did not go through.', c.why); }
  }
}
