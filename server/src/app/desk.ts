import { createHash, randomBytes } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { crossingIn, isEnded, readMarks, readTx } from '../chain/crossing.ts';
import { FRESH, KINDS, askText, didSay, fileOf, hereText, isLetter, isPlan } from '../chain/entry.ts';
import type { Entry, Letter, SealedPlan } from '../chain/entry.ts';
import { coinText, key, label } from '../chain/input.ts';
import { unfit } from '../chain/names.ts';
import { balances } from '../chain/read.ts';
import { BORN, SPEAKS } from '../chain/rules.ts';
import { ChainError } from '../chain/types.ts';
import type { CoinRef } from '../chain/types.ts';
import type { Door } from './door.ts';
import type { Card, Coin, Store } from './store.ts';
import type { View } from './view.ts';
import type { Watch } from './watch.ts';

const DAY = 86_400_000, /** messages a holder may send to one AI in a day */ A_DAY = 3, MOST_LETTERS = 200;
/** The message people sign with their wallet to change the page of their coin. The fields are exactly the ones they send. */
export const editText = (o: { mint: string; about: string; x: string; site: string; at: number }) => `Singularity: change the page of ${o.mint}\nabout: ${o.about}\nx: ${o.x}\nsite: ${o.site}\nat: ${o.at}`;
const isRef = (r: CoinRef) => !!r && [r.mint, r.pool, r.parent, r.table, r.position, r.feeKey, r.keeper].every(x => { try { return new PublicKey(String(x)).toBase58() === x; } catch { return false; } }) && [r.decimals, r.tickLower, r.tickUpper].every(Number.isInteger);
const no = (why: string, status = 400) => Object.assign(new ChainError(why), { status });
/** Only an AI whose coin this is may do these. */
const RULES: Entry['kind'][] = ['page', 'launch'];

export type DeskOptions = { connection: Connection; store: Store; watch: Watch; door: Door; view: View; say(kind: string, data: unknown): void; /** checks the two links of a page */ links(b: Record<string, unknown>): { x: string; site: string }; /** writes the public description of a coin */ describe(card: Omit<Card, 'meta'>, name: string): void };

/** Everything that arrives with a signature: the lines and plans of the keeper, and what people sign for free. */
export class Desk {
  private o: DeskOptions; constructor(o: DeskOptions) { this.o = o; }
  private coin(mint: unknown): Coin { const coin = typeof mint === 'string' ? this.o.store.coins.get(mint) : undefined; if (!coin) throw no('There is no such coin here.', 404); return coin; }
  /** Fresh, and really signed by this wallet. */
  private signed(b: Record<string, unknown>, wallet: string, text: string) { const at = b.at as number; if (!Number.isSafeInteger(at) || Math.abs(Date.now() - at) > FRESH) throw no('This took too long. Sign it again.'); return didSay(wallet, text, b.signature); }

  /** A line for the log. Only the sealed wallet of that very coin can write one, and a takeover has to be on the chain. */
  async entry(l: Letter) {
    const e = l?.entry as Entry | undefined, wrong = () => no('That is not a valid entry.'); if (!e || typeof e !== 'object' || !l.more || typeof l.more !== 'object') throw wrong();
    const coin = this.coin(e.coin), { store, watch, say } = this.o, text = (v: unknown, most: number) => typeof v === 'string' && v.length <= most; if (!coin.ref.keeper) throw wrong();
    if (!/^[\w-]{8,90}$/.test(String(e.id)) || !KINDS.includes(e.kind) || !Number.isSafeInteger(e.at) || !text(e.text, 400) || !e.text || !text(e.why, 200) || !(e.cost === null || text(e.cost, 40)) || !(e.signature === null || /^[1-9A-HJ-NP-Za-km-z]{80,90}$/.test(String(e.signature)))) throw wrong();
    if (!isLetter(new PublicKey(coin.ref.keeper), l)) throw no('The seal of this entry is wrong.');
    const { id, coin: mint, at, kind, why, cost, signature, seal } = e, line: Entry = { id, coin: mint, at, kind, text: e.text, why, cost, signature, seal }, { more } = l; let step = 0;
    if (kind === 'crossed') await this.crossed(coin, line, more.usd); else if (kind === 'sold') await this.sold(coin, line); else if (RULES.includes(kind) && !coin.crossed) throw no('This coin still belongs to its human.');
    if (kind === 'step') { step = Number(new RegExp(`^step-${mint}-([2-8])$`).exec(id)?.[1] ?? 0); if (!step) throw wrong(); }
    if (kind === 'launch-born' && coin.crossed?.how === 'born' && signature) store.birth(mint, at, signature);
    if (kind === 'launch') for (const ref of store.waiting()) if (ref.parent === mint) await watch.open(ref.mint).catch(() => {});
    if (!store.write(line)) return { ok: true };
    if (step && store.gold(mint, step)) say('steps', { [mint]: { slices: coin.slices, average: watch.average(mint) } });
    if (kind === 'page' && typeof more.about === 'string') { store.describe(mint, { about: label(more.about, 'The text about it', 400) }); this.o.describe(coin, coin.meta); }
    if (kind === 'answer' && typeof more.to === 'string' && store.answer(mint, more.to, line.text, at)) say('talk', { coin: mint, ...store.said(more.to) });
    say('entry', line); void watch.wallets(mint).catch(() => {}); if (kind !== 'wait') say('coin', coin); return { ok: true };
  }
  /** The takeover is only shown when Solana has it, and what way it was is read from there. */
  private async crossed(coin: Coin, e: Entry, usd: unknown) {
    if (coin.crossed) return; const { connection, store, say } = this.o, keeper = coin.ref.keeper!; if (typeof usd !== 'number' || !Number.isFinite(usd) || usd < 0 || !e.signature) throw no('That is not a valid entry.');
    const [tx, [marks]] = await Promise.all([readTx(connection, e.signature), readMarks(connection, [keeper])]); if (!tx || !marks.crossed) throw no('The takeover is not on the chain yet.', 503); const how = crossingIn(tx, coin.mint, keeper); if (!how) throw no('That transaction is not the takeover of this coin.');
    const { at, signature } = e; store.cross(coin.mint, { how, at, signature, usd }); if (marks.ended) store.sell(coin.mint, at); say('crossed', { coin: coin.mint, how, at, signature, usd });
  }
  private async sold(coin: Coin, e: Entry) {
    if (coin.sold) return; const { connection, store } = this.o, keeper = coin.ref.keeper!; if (!e.signature) throw no('That is not a valid entry.');
    const [tx, [marks]] = await Promise.all([readTx(connection, e.signature), readMarks(connection, [keeper])]); if (!tx || !marks.ended) throw no('This is not on the chain yet.', 503); if (!isEnded(tx, coin.mint, keeper)) throw no('That transaction does not say so.'); store.sell(coin.mint, e.at);
  }

  /** An AI is about to launch a coin. From now on we look for it, the same way as for everybody's. */
  async plan(l: SealedPlan) {
    const p = l?.plan, by = this.coin(p?.by), { ref } = p; if (!by.crossed || !by.ref.keeper || !isRef(ref) || ref.parent !== by.mint || !isPlan(new PublicKey(by.ref.keeper), l)) throw no('That is not a valid plan.');
    if ((await this.o.door.address(ref.mint)) !== ref.keeper) throw no('That is not the sealed wallet of this coin.');
    const { store } = this.o, old = store.prepared(ref.mint); if (store.coins.has(ref.mint) || old.some(x => x.ref.position === ref.position)) return { ok: true };
    const card = old[0]?.card ?? { ...coinText(p), picture: '', x: '', site: '', meta: fileOf(ref.mint), chosen: BORN }; if (!old.length) this.o.describe(card, card.meta);
    store.prepare({ card, ref, launcher: by.ref.keeper, first: '0', last: 0, made: { transactions: [], keys: [], costSol: '0', firstBuyOut: '0' }, sent: 1, ticket: randomBytes(16).toString('hex') }); return { ok: true };
  }

  /** The human changes the page of his own coin, for as long as he is in charge. */
  edit(b: Record<string, unknown>) {
    const coin = this.coin(b.mint), { store } = this.o, at = b.at as number, said = { mint: coin.mint, about: String(b.about ?? ''), x: String(b.x ?? ''), site: String(b.site ?? ''), at };
    if (coin.crossed) throw no('Human control of this coin has ended. Only its AI can change this page.', 403); if (!this.signed(b, coin.launcher, editText(said))) throw no('Only the wallet that launched this coin can change its page.', 403);
    const about = said.about === '' ? '' : label(said.about, 'The text about it', 400), links = this.o.links(said); if (!store.edit(coin.mint, at)) throw no('This change was already made. Sign a new one.');
    store.describe(coin.mint, { about, ...links }); this.o.describe(coin, coin.meta); this.o.say('coin', coin); return { coin: this.o.view.card(coin) };
  }
  /** "I am here", for all coins of that wallet. The keeper checks the signature again itself. */
  here(b: Record<string, unknown>) {
    const wallet = key(b.wallet, 'The wallet').toBase58(), at = b.at as number, { store } = this.o, his = [...store.coins.values()].filter(c => c.launcher === wallet && c.parent && !c.crossed); if (!his.length) throw no('This wallet has no coin here that a human runs.');
    if (!this.signed(b, wallet, hereText({ wallet, at }))) throw no('This wallet did not sign that.', 403); if (!store.sign({ wallet, at, signature: String(b.signature) })) throw no('This was already used. Sign a new one.'); for (const c of his) this.o.say('coin', c); return { ok: true, coins: his.map(c => c.mint) };
  }
  /** A holder writes to the AI of a coin. It may answer, and it never takes orders. */
  async ask(b: Record<string, unknown>) {
    const coin = this.coin(b.mint), wallet = key(b.wallet, 'The wallet').toBase58(), { store, view, connection } = this.o, at = b.at as number, text = typeof b.text === 'string' ? b.text : '';
    if (!coin.parent) throw no('This coin has no AI. It stays run by its human founder.'); if (!coin.crossed && coin.slices < SPEAKS) throw no(`The AI of this coin does not speak yet. It starts with slice ${SPEAKS}.`);
    if (!this.signed(b, wallet, askText({ mint: coin.mint, text, at }))) throw no('This wallet did not sign that.', 403); if (label(text, 'The message', MOST_LETTERS * 4) !== text || [...text].length > MOST_LETTERS) throw no(`A message can have ${MOST_LETTERS} letters at most.`); const why = unfit(text); if (why) throw no(`The message has ${why} in it. Write it without that.`);
    const { amounts, slot } = await balances(connection, [{ mint: coin.mint, owner: wallet }]); store.hold(coin.mint, wallet, amounts[0], slot); if (!amounts[0]) throw no('Only holders can write to the AI of this coin.', 403);
    const now = view.time(); if (store.asked(coin.mint, wallet, now - DAY) >= A_DAY) throw no(`You can send ${A_DAY} messages a day to one coin.`, 429);
    const signature = bs58.encode(bs58.decode(String(b.signature))), id = createHash('sha256').update(`${coin.mint} ${signature}`).digest('hex').slice(0, 24); if (!store.ask(coin.mint, { id, from: wallet, text, at, signature }, now)) throw no('This message was already sent.'); this.o.say('talk', { coin: coin.mint, ...store.said(id) }); return { ok: true, id };
  }
  /** What the keeper asks for: open messages of the last two days. */
  questions(mint: unknown) { return this.o.store.unanswered(this.coin(mint).mint, this.o.view.time() - 2 * DAY); }
}
