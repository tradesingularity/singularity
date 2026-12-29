import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import { START_CAP_SOL } from '../chain/config.ts';
import { crossingSteps, earnsSteps, endedSteps, findCrossing, findEnded, readMarks, sameMarks } from '../chain/crossing.ts';
import type { Mark, Ways } from '../chain/crossing.ts';
import { didSay, hereText, seal } from '../chain/entry.ts';
import type { Entry, More } from '../chain/entry.ts';
import { launcherOf } from '../chain/fees.ts';
import { readWorth } from '../chain/goal.ts';
import type { Worth } from '../chain/goal.ts';
import { unfit } from '../chain/names.ts';
import { isLive, nameOf } from '../chain/read.ts';
import { EARNS, FREE_THOUGHTS, LOUD, MINUTES, POWERS, SLICES, listen, slicesAt, stepsTo, turnOf } from '../chain/rules.ts';
import type { How } from '../chain/rules.ts';
import type { CoinRef } from '../chain/types.ts';
import { refuse } from './gate.ts';
import { Hands, passOf } from './hands.ts';
import { Human, openingOf } from './human.ts';
import { alone, isAi, pointOf, report, said, usdText } from './known.ts';
import type { Known, Shared } from './known.ts';
import { Life } from './life.ts';
import { Market } from './market.ts';
import type { Listed } from './market.ts';
import type { Mind } from './mind.ts';
import { Money } from './money.ts';
import type { Sealer } from './sealer.ts';
import { Disagree, Twice } from './twice.ts';
import { quoted } from './words.ts';

const nap = (ms: number) => new Promise(done => setTimeout(done, ms)), AT_ONCE = 4, LOOK_AT_FEES = 300, SLOW = 30_000;
export type Settings = { /** two Solana connections of different people */ a: Connection; b: Connection; /** the market server */ market: string; /** its address for the public */ pages: string; front?: string; sealer: Sealer; mind: Mind; /** seconds the mind has for an answer */ patience?: number; /** how many AIs may think at the same time. One, when the model runs on this computer */ atOnce?: number; /** only on a private copy, where time can jump: then a jump counts as time that really passed */ leap?: boolean };
/** Why a coin went to its AI, for its log. */
const WHY: Record<Ways, (k: Known) => string> = {
  ascension: k => `It was worth ${usdText(pointOf(k))} or more as an average over ${MINUTES} minutes.`, betrayal: () => 'The wallet that launched it sold or moved away some of its coins.',
  silence: k => `There was no sign of its human for ${k.chosen.silent} hours.`, dayone: () => 'Its human gave it to an AI at the launch.',
};

/**
 * Holds the keys of all coins, watches the humans, splits the fees and does the takeover. It believes the market server nothing that matters: who launched, what was chosen, what a coin is worth and who is in charge all come from the chain.
 * It remembers nothing that could be lost: started from nothing, it finds everything again on the chain and in its own signed lines. Only the clock of silence starts again, in favour of the human.
 */
export class Keeper {
  readonly known = new Map<string, Known>(); private centers = new Map<string, CoinRef>(); private tickers = new Map<string, string>(); private odd = new Map<string, number>(); private o: Settings; private s: Shared; private money: Money; private life: Life; private stopped = false;
  private time = 0; private clock = 0; private solUsd = 0; private worth = new Map<string, number | null>(); private heard = new Map<string, { at: number; when: number }>();
  constructor(o: Settings) {
    this.o = o; const both = new Twice(o.a, o.b), market = new Market(o.market, o.pages, o.front);
    this.s = { a: o.a, both, hands: new Hands(o.a, o.b, both), market, sealer: o.sealer, pages: o.pages, now: () => this.time, worth: mint => this.worth.get(mint) ?? null, solUsd: () => this.solUsd, route: ref => this.route(ref), ticker: mint => { const t = this.tickers.get(mint ?? '') ?? ''; return /^[A-Z0-9]{1,11}$/.test(t) && !unfit(t) ? t : 'another coin'; }, tell: (k, line, more = {}) => this.tell(k, line, more) };
    this.money = new Money(this.s); this.life = new Life(this.s, this.money, o.mind, o.patience ?? 60);
  }

  /** The address of a coin's sealed wallet. */
  async address(mint: string) { return (await this.pair(mint)).publicKey.toBase58(); }
  private pair(mint: string) { return this.o.sealer.key(`singularity/coin/${new PublicKey(mint).toBase58()}`); }
  /** Somebody wants the money of a coin that belongs to its AI. This is the real payment to a stranger, shown to the same gate that everything passes before it is signed. It is never signed or sent: only what the gate says goes back. */
  async take(mint: string): Promise<{ sol: string; refused: string } | null> {
    const k = this.known.get(mint); if (!k || !isAi(k)) return null; const me = new PublicKey(await this.address(mint)), sol = await this.o.a.getBalance(me);
    const refused = await refuse([SystemProgram.transfer({ fromPubkey: me, toPubkey: Keypair.generate().publicKey, lamports: Math.max(1, sol) })], passOf(k, this.s.route(k.ref))); return refused ? { sol: String(sol), refused: refused.replace(/ \([^()]*\)$/, '') } : null;
  }
  /** For the pages: when somebody was last seen, how long until silence, and what the mind does. */
  watching() { return { now: this.time * 1000, coins: Object.fromEntries([...this.known].map(([mint, k]) => [mint, report(k)])) }; }

  async run(pause: number) {
    const loop = async (step: () => Promise<void>, ms: number) => { while (!this.stopped) { await step().catch(x => { if (!this.stopped) console.error('keeper:', said(x)); }); for (let t = 0; t < ms && !this.stopped; t += 250) await nap(Math.min(250, ms)); } };
    await Promise.all([loop(() => this.look(), pause), loop(() => this.think(), pause * 2)]); await Promise.race([Promise.allSettled(this.slow.values()), nap(SLOW)]);
  }
  stop() { this.stopped = true; }
  private looking: Promise<void> = Promise.resolve(); private thinking: Promise<void> = Promise.resolve();
  look(): Promise<void> { return (this.looking = this.looking.catch(() => {}).then(() => this.watch())); }
  /** Lets every AI think whose time has come. */
  think(): Promise<void> {
    return (this.thinking = this.thinking.catch(() => {}).then(async () => {
      // one round. Whoever just got a coin comes first, also when that happens in the middle of the round. Then those whose holders wait for an answer. Watching goes on meanwhile, in its own loop
      const done = new Set<string>(), busy = new Set<Known>(), turn = (k: Known) => `${k.ref.mint} ${k.how}`, next = () => { const open = [...this.known.values()].filter(k => !busy.has(k) && !done.has(turn(k))); return open.find(k => isAi(k) && k.asked === null) ?? open.find(k => k.asks) ?? open[0]; };
      await Promise.all(Array.from({ length: this.o.atOnce ?? AT_ONCE }, async () => { for (let k; !this.stopped && (k = next()); ) { done.add(turn(k)); busy.add(k); await this.life.tend(k).catch(x => console.error(`keeper: ${k!.ref.mint}:`, said(x))); busy.delete(k); await this.s.market.post(); } }));
    }));
  }
  /** One coin that takes long holds up nobody: the others go on, and it is left out until it is done. Time it misses never counts as silence. */
  private slow = new Map<Known, Promise<void>>();
  private async each(list: Known[], work: (k: Known) => Promise<void>) {
    let i = 0; await Promise.all(Array.from({ length: AT_ONCE }, async () => { for (let k: Known | undefined; (k = list[i++]) && !this.stopped; ) { const me = k; if (this.slow.has(me)) continue; const job = work(me).catch(x => console.error(`keeper: ${me.ref.mint}:`, said(x))).finally(() => this.slow.delete(me)); this.slow.set(me, job); let bell: NodeJS.Timeout | undefined; await Promise.race([job, new Promise(done => { bell = setTimeout(done, SLOW); })]); clearTimeout(bell); } }));
  }
  /** What already happened to these coins, by both connections. null where they differ. Only the marks are compared: anybody can send money to their addresses all the time. */
  private async marksOf(coins: Known[]) {
    const keepers = coins.map(k => k.pair.publicKey.toBase58()); for (let t = 0; ; t++) { const [a, b] = await Promise.all([readMarks(this.o.a, keepers), readMarks(this.o.b, keepers)]), out = a.map((m, i) => (sameMarks(m, b[i]) ? m : null)); if (t > 3 || out.every(Boolean)) return out; await nap(400); }
  }

  // ------------------------------------------------------------------ one look at everything
  private async watch() {
    // the market's door is part of it: while people can't reach it, nobody can say "I am here"
    const door = await this.hear().then(() => true, x => { console.error('keeper: the market can’t be reached, so no time counts as silence:', said(x)); return false; }); await this.learn().catch(x => console.error('keeper:', said(x))); await this.s.market.post();
    const coins = [...this.known.values()], refs = [...this.centers.values(), ...coins.map(k => k.ref)], human = coins.filter(k => k.human && !isAi(k)), before = this.time; if (!coins.length) return;
    try {
      const marks = new Map((await this.marksOf(coins)).map((m, i) => [coins[i], m])); marks.forEach((m, k) => { if (!m) return; k.marks = { crossed: k.marks.crossed || m.crossed, ended: k.marks.ended || m.ended, earns: k.marks.earns || m.earns }; if (k.marks.earns) k.slices = Math.max(k.slices, EARNS); });
      const point = (mint: string) => { const k = this.known.get(mint); return k ? pointOf(k) : 0; }, [a, b] = await Promise.all([readWorth(this.o.a, refs, point), readWorth(this.o.b, refs, point)]); if (Math.abs(a.now - b.now) > 30 || Math.abs(a.solUsd / b.solUsd - 1) > 0.02) throw new Disagree(); this.time = Math.max(before, Math.min(a.now, b.now)); this.solUsd = Math.min(a.solUsd, b.solUsd);
      const near = (x: number | null, y: number | null) => (x === null ? y === null : y !== null && Math.abs(x / y - 1) < 0.02), agree = (mint: string) => { const [x, y] = [a, b].map(w => w.worth.get(mint)!) as [Worth, Worth]; return near(x.counted, y.counted) ? { counted: x.counted === null ? null : Math.min(x.counted, y.counted!) } : null; };
      for (const ref of refs) this.worth.set(ref.mint, agree(ref.mint)?.counted ?? null);
      // how much time went by. Never more than this computer's own clock says, except on a private copy, where time can jump
      const mine = performance.now() / 1000, passed = before ? Math.min(this.time - before, this.o.leap ? Infinity : mine - this.clock + 2) : 0; this.clock = mine;
      await this.each(coins, async k => {
        const same = agree(k.ref.mint); k.average = same?.counted ?? k.average; if (k.human && !k.marks.ended) await k.human.look().catch(x => { console.error(`keeper: ${k.ref.mint}: watching its human:`, said(x)); });
        if (k.human && !isAi(k)) { const h = this.heard.get(k.launcher.toBase58()); if (h) k.heard = Math.max(k.heard, h.when); k.quiet = listen(k.quiet, { passed, fine: door && !!same && !!marks.get(k) && k.human.fine, sign: this.time - Math.max(k.human.sign, k.heard) }); }
        // as long as nobody is sure what already happened to it, nothing is done
        if (marks.get(k)) await alone(k, () => this.turn(k, same?.counted ?? null));
      });
    } catch (x) { for (const k of human) k.quiet = listen(k.quiet, { passed: 0, fine: false, sign: Infinity }); throw x; }
    await this.s.market.post();
  }

  /** Free signatures from our page. A new one counts from the moment it was signed. */
  private async hear() {
    for (const s of await this.s.market.signs()) {
      if (!Number.isSafeInteger(s?.at) || s.at <= (this.heard.get(s.wallet)?.at ?? 0) || !didSay(s.wallet, hereText(s), s.signature)) continue;
      const at = s.at / 1000; if (!this.o.leap && at > Date.now() / 1000 + 300) continue; this.heard.set(s.wallet, { at: s.at, when: this.o.leap ? this.time : Math.min(at, this.time || at) });
    }
  }

  // ------------------------------------------------------------------ whose coin is it, and which powers does its AI have
  private async turn(k: Known, counted: number | null) {
    if (k.marks.crossed && !isAi(k)) await this.recall(k);
    if (!isAi(k)) {
      const how = turnOf({ point: k.chosen.point, fewer: !!k.human?.fewer, average: counted, quiet: k.quiet, silent: k.chosen.silent }); if (how) return this.cross(k, how);
      const slices = slicesAt(stepsTo(pointOf(k), START_CAP_SOL * this.solUsd), counted, k.slices); if (slices > k.slices) await this.rise(k, slices);
    } else if ((k.how === 'ascension' || k.how === 'dayone') && k.human?.fewer && !k.marks.ended) return this.end(k);
    // the human gets his part whatever the AI decides, and so does Singularity while a human is in charge
    if (this.time - k.looked >= LOOK_AT_FEES && (!isAi(k) || (k.human && !k.marks.ended))) { k.looked = this.time; await this.money.pay(k); }
  }

  /** More slices turn gold. With the sixth its AI starts to earn, which is written on the chain, and everything before that is split by the old rule. */
  private async rise(k: Known, slices: number) {
    if (slices >= EARNS && !k.marks.earns) { await this.last(k); await this.mark(k, 'earns', await earnsSteps(k.ref.mint, k.pair.publicKey, await this.s.hands.rent(0))); }
    const from = k.slices; k.slices = slices; const says: Record<number, string> = { 3: ' From now on it writes updates and answers holders.', 6: ' From now on 10% of the fees belong to it.' };
    for (let n = from + 1; n <= slices; n++) this.tell(k, { id: `step-${k.ref.mint}-${n}`, at: this.time * 1000 + n, kind: 'step', text: `Slice ${n} of ${SLICES} is gold.${POWERS[n] ? ` ${POWERS[n]}.${says[n] ?? ''}` : ''}`, why: k.average ? `The coin was worth ${usdText(k.average)} as an average over ${MINUTES} minutes.` : '', signature: null });
  }
  /** Fees that were earned under the old rule are split by it. When that doesn't work now, it must not hold up what comes next: then they wait and follow the new rule. */
  private async last(k: Known) { await this.money.pay(k, { now: true, why: 'The rule for the fees is about to change, so everything until now was split by the old one.' }).catch(x => console.error(`keeper: ${k.ref.mint}: the last fees under the old rule stay in the pool:`, said(x))); }
  private async mark(k: Known, mark: Mark, steps: Parameters<Hands['send']>[2]): Promise<{ signature: string; at: number }> {
    const signature = await this.s.hands.send(k.pair, passOf(k, this.route(k.ref)), steps, { units: 90_000 }); if (!(await this.marksOf([k]))[0]?.[mark]) throw new Error(`It went through, but the mark “${mark}” is not to be seen yet.`);
    k.marks[mark] = true; return { signature, at: (await this.s.hands.time(signature)) || this.time * 1000 };
  }
  /** The takeover. One way only: the network takes this transaction once, and nothing in here goes back. */
  private async cross(k: Known, how: Ways) {
    if (how !== 'dayone') await this.last(k); const usd = await this.value(k), { signature, at } = await this.mark(k, 'crossed', await crossingSteps(k.ref.mint, how, k.pair.publicKey, await this.s.hands.rent(0))); if (how === 'betrayal' || how === 'silence') k.marks.ended = true;
    this.belongs(k, how, Math.floor(at / 1000)); k.asked = null; this.time = Math.max(this.time, k.since! + 1); this.crossedLine(k, how, signature, at, usd);
  }
  private belongs(k: Known, how: How, since: number) { k.how = how; k.since = since; k.slices = SLICES; k.resting = false; }
  private crossedLine(k: Known, how: Ways, signature: string, at: number, usd: number) { this.tell(k, { id: `crossed-${signature.slice(0, 24)}`, at, kind: 'crossed', text: `Human control has ended. ${WHY[how](k)}`, why: '', signature }, { usd, how }); }
  /** What it is worth at this moment, in dollars. */
  private async value(k: Known): Promise<number> { return Math.round(k.average ?? (await this.money.look(k)).prices.at(-1)! * 1e9 * this.solUsd); }
  /** After a takeover control can't change any more. But a human who sells then loses his part of the fees for good. */
  private async end(k: Known) { await this.last(k); const { signature, at } = await this.mark(k, 'ended', await endedSteps(k.ref.mint, k.pair.publicKey, await this.s.hands.rent(0))); this.soldLine(k, signature, at); }
  private soldLine(k: Known, signature: string, at: number) { this.tell(k, { id: `sold-${signature.slice(0, 24)}`, at, kind: 'sold', text: 'The wallet that launched it sold or moved away some of its coins. The human’s part of the fees has ended for good.', why: '', signature }); }
  /** The mark is there, but this program didn't see how it came. The chain knows. */
  private async recall(k: Known) {
    const me = k.pair.publicKey.toBase58(), found = (await findCrossing(this.o.a, k.ref.mint, me)) ?? (await findCrossing(this.o.b, k.ref.mint, me)), kept: Ways = k.chosen.point === 'dayone' ? 'dayone' : 'ascension';
    // the marks were seen by both connections, the way is told by one. A Betrayal or a Silence always leaves the second mark too, so without it that is not true
    const how: Ways = found && (k.marks.ended || found.how === kept) ? found.how : k.marks.ended ? 'betrayal' : kept; this.belongs(k, how, found ? Math.floor(found.at / 1000) : this.time);
    if (found && ![...k.told].some(id => id.startsWith('crossed-'))) this.crossedLine(k, how, found.signature, found.at, await this.value(k));
    if (k.marks.ended && (how === 'ascension' || how === 'dayone') && ![...k.told].some(id => id.startsWith('sold-'))) { const e = await findEnded(this.o.a, k.ref.mint, me); if (e) this.soldLine(k, e.signature, e.at); }
  }

  // ------------------------------------------------------------------ new coins on the market. Each is checked on the chain by both connections before anything is done for it, its parents first
  private async learn() {
    for (const c of await this.s.market.coins()) {
      const mint = c?.ref?.mint, k = this.known.get(mint); if (k) { k.asks = Number(c.asks) > 0; if (!isAi(k)) k.about = quoted(c.about, 400); continue; } if (this.centers.has(mint) || Date.now() - (this.odd.get(mint) ?? 0) < 30_000) continue;
      try { await this.meet(c); } catch (x) { this.odd.set(mint, Date.now()); console.error(`keeper: ${String(mint).slice(0, 44)}:`, said(x)); }
    }
  }
  private async meet(c: Listed) {
    const { mint: m, pool, parent: p, table, decimals, tickLower, tickUpper, position, feeKey, keeper } = c.ref, ref: CoinRef = { mint: m, pool, parent: p, table, decimals, tickLower, tickUpper, position, feeKey, keeper }, mint = new PublicKey(ref.mint); if (ref.parent && !this.known.has(ref.parent) && !this.centers.has(ref.parent)) return; const pair = ref.parent ? await this.pair(ref.mint) : null, { both } = this.s;
    if ((pair?.publicKey.toBase58() ?? null) !== ref.keeper || !(await isLive(both, ref))) throw new Error('This coin is not what the market says.'); if (!pair) { if (this.centers.size) throw new Error('There is only one center.'); this.centers.set(ref.mint, ref); this.tickers.set(ref.mint, nameOf((await both.getAccountInfo(mint))!, mint)?.ticker ?? ''); return; }
    const [launcher, info, x, y] = await Promise.all([launcherOf(both, ref), both.getAccountInfo(mint), openingOf(this.o.a, ref), openingOf(this.o.b, ref)]), text = nameOf(info!, mint)!; if (x.signature !== y.signature) throw new Disagree();
    // when the wallet that launched it is the sealed wallet of the coin it is paired with, its launcher was an AI. Everybody else can only pair with the center: he would get his fees in a coin of his own, and lose control by selling them
    const born = !!this.known.get(ref.parent!)?.pair.publicKey.equals(launcher), lines = await this.s.market.lines(ref.mint, pair.publicKey), most = (what: RegExp) => Math.max(0, ...lines.map(e => +(what.exec(e.id)?.[1] ?? 0))), mission = unfit(text.chosen!.mission) ? '' : text.chosen!.mission, thoughts = lines.filter(e => /-t\d+-\d+$/.test(e.id));
    if (!born && !this.centers.has(ref.parent!)) throw new Error('Only an AI may pair a coin with its own.');
    const k: Known = {
      ref, pair, launcher, chosen: { ...text.chosen!, mission: quoted(mission, 120) }, opened: x.at, name: quoted(text.name, 32), ticker: quoted(text.ticker, 11), about: quoted(c.about, 400), marks: { crossed: false, ended: false, earns: false }, how: null, since: null, human: born ? null : new Human(this.o.a, this.o.b, ref, launcher, x), quiet: LOUD, heard: 0,
      slices: Math.min(SLICES - 1, Math.max(1, most(/^step-\w+-(\d)$/))), average: null, looked: 0, paid: Math.max(x.at, ...lines.filter(e => e.kind === 'collect').map(e => e.at / 1000)), asked: thoughts.length ? Math.max(...thoughts.map(e => e.at / 1000)) : null, used: most(/-t(\d+)(?:-\d+)?$/), credit: Math.max(FREE_THOUGHTS, most(/^costs-\w+-u(\d+)-/)), resting: false, told: new Set(lines.map(e => e.id)), busy: Promise.resolve(),
    };
    if (born) this.belongs(k, 'born', x.at); this.known.set(ref.mint, k); this.tickers.set(ref.mint, k.ticker); const parent = this.known.get(ref.parent!)?.ticker, id = `launch-born-${ref.mint}`; if (k.told.has(id)) return;
    this.tell(k, { id, at: x.at * 1000, kind: 'launch-born', text: born ? `Launched by the AI of $${parent}. It never had a human.` : 'Launched by a human. Our code watches the wallet that launched it from now on.', why: '', signature: x.signature });
  }
  private route(ref: CoinRef): CoinRef[] { const way = [ref]; for (let at = ref.parent; at; at = way[0].parent) way.unshift(this.known.get(at)?.ref ?? this.centers.get(at)!); return way; }
  private tell(k: Known, line: Omit<Entry, 'coin' | 'seal' | 'cost'> & { cost?: string }, more: More = {}) { if (k.told.has(line.id)) return; k.told.add(line.id); const { id, at, kind, text, why, cost = null, signature } = line; this.s.market.tell(seal(k.pair, { id, at, kind, text, why, cost, signature, coin: k.ref.mint }, more)); }
}
