// Launches without the AI part. It runs inside the website at Vercel, only while somebody asks, and holds no key of any coin: every pool is Raydium's own, its supply is locked there for good, and the wallet that launched a coin gets its fee key.
// The big server (src/app) with the keeper is another thing. It takes over when the sealed chip runs.
import { createHash, randomBytes } from 'node:crypto';
import { Keypair, PublicKey, VersionedTransaction, type Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import { KINDS, guarded, shape, signed, visitor, type Shape } from '../app/common.ts';
import { deliver, slots } from '../app/deliver.ts';
import { CENTER_DECIMALS, CENTER_ID, loadCenter, type Center } from '../chain/center.ts';
import { DECIMALS, KEEPER_START_SOL, START_CAP_SOL, SUPPLY } from '../chain/config.ts';
import { pendingFees } from '../chain/fees.ts';
import { readWorth } from '../chain/goal.ts';
import { choicesOf, coinText, key, label } from '../chain/input.ts';
import { buildLaunch, launchCost, resumeLaunch, type Launch } from '../chain/launch.ts';
import { unfit } from '../chain/names.ts';
import { loadRoute, type LivePool } from '../chain/pool.ts';
import { ANY, arrived, balances, isLive, parseTrade, readPrices, tradeFrom } from '../chain/read.ts';
import { MINUTES, POINTS, slicesAt, stepsTo, type Choices } from '../chain/rules.ts';
import { buildTrade, quote } from '../chain/trade.ts';
import { cosign } from '../chain/tx.ts';
import { ChainError, type CoinRef, type Side } from '../chain/types.ts';
import { buildCollect } from './collect.ts';
import type { Db, Row } from './db.ts';

type Card = { name: string; ticker: string; about: string; picture: string; x: string; site: string; /** the file with the public description */ meta: string; chosen: Choices };
type Coin = { mint: string; at: number; launcher: string; ref: CoinRef; card: Card };
type Plan = { ref: CoinRef; card: Card; first: string; last: number; transactions: string[]; /** of the new accounts. Worth nothing once the coin is open */ keys: string[]; costSol: string; firstBuyOut: string };
type Kind = 'trade' | 'launch' | 'collect';
type News = { signature: string; coin: string; trader: string; side: Side; sol: string; tokens: string; at: number };
type Known = { raw: Uint8Array; signature: string; kind: Kind; mint: string; position: string; index: number; last: number };
export type Settings = { connection: Connection; db: Db; /** where this answers, for the texts inside the coins */ url: string; site: string; /** the only wallet that may launch $SNGL */ house?: string };

const nap = (ms: number) => new Promise(done => setTimeout(done, ms)), hash = (b: Uint8Array | string) => createHash('sha256').update(b).digest('hex'), round = (n: number) => Math.round(n * 100) / 100;
const MINUTE = 60_000, HOUR = 60 * MINUTE, DAY = 24 * HOUR, MOST_PIXELS = 1024, MOST_BYTES = 700_000, MOST_WAITING = 400, WHOLE = Number(SUPPLY) / 10 ** DECIMALS;
/** The name of the coin in the middle. Nobody else may use it, or people would buy the wrong one. */
const OURS = /^(SNGL|SINGULARITY)$/;
const LIMITS: Record<string, [number, number][]> = { read: [[240, 60]], quote: [[200, 60]], build: [[30, 60], [400, 3600]], launch: [[6, 60], [30, 3600]], picture: [[20, 3600]], wallet: [[60, 60], [600, 3600]] };
/** All visitors together, per minute, and what everybody gets in any case. */
const TOTAL: Record<string, [number, number]> = { quote: [900, 20], wallet: [600, 10], launch: [60, 2], picture: [120, 2] };
const json = (v: unknown, o: { status?: number; /** seconds the network of Vercel may give the same answer to everybody */ keep?: number } = {}) => new Response(JSON.stringify(v), { status: o.status ?? 200, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(o.keep && { 'cache-control': 'public, max-age=0, must-revalidate', 'vercel-cdn-cache-control': `public, s-maxage=${o.keep}, stale-while-revalidate=${o.keep}` }) } });
const problem = (text: string, status = 400, more = {}) => Object.assign(new ChainError(text), { status, ...more });

/** The pool of a coin, and $SNGL when the coin is paired with it. */
type Pools = { pools: LivePool[]; center: Center | null };
const paired = (ref: CoinRef) => ref.parent === CENTER_ID;

export class Open {
  private o: Settings; private coins = new Map<string, Coin>(); private news: News[] = []; private loaded = 0; private changed = 0; private loading: Promise<void> | null = null;
  private caps = new Map<string, number>(); private solUsd = 0; private solAt = 0; /** SOL for one $SNGL */ private center = 0; private raised: Center['raised'] = null; private centerAt = 0; private within = new Map<string, number>(); private looked = 0; private looking: Promise<void> | null = null; private cost = { at: 0, sol: 0 };
  private used = new Map<string, number[]>(); private shared = new Map<string, { until: number; pools: Promise<Pools> }>(); private sending = new Map<string, Promise<unknown>>(); private reading = new Map<string, { until: number; p: Promise<void> }>(); private making = new Set<string>(); private searched = 0;
  constructor(o: Settings) { this.o = o; }

  // ---------------------------------------------------------------- what we know
  /** The list of coins. Asked often while something happens, and rarely when nothing does, so the free database can sleep. */
  private async list(now = false) {
    const old = Date.now() - this.loaded; if (!now && this.loaded && old < (Date.now() - this.changed < 20 * MINUTE ? 12_000 : 6 * MINUTE)) return;
    this.loading ??= (async () => {
      const [coins, news] = await Promise.all([this.o.db.all('select mint, at, launcher, ref, card from @coins where not hidden'), this.o.db.all('select * from @trades order by at desc limit 30')]), next = new Map(coins.map(r => [r.mint as string, coinOf(r)]));
      if (next.size !== this.coins.size) this.changed = Date.now(); this.coins = next; this.news = news.filter(r => next.has(r.mint)).map(newsOf); this.loaded = Date.now();
      if (Date.now() - this.changed < 20 * MINUTE && Date.now() - this.searched > MINUTE) { this.searched = Date.now(); void this.lost().catch(() => {}); }
    })().finally(() => { this.loading = null; }); await this.loading;
  }
  private async coin(mint: unknown): Promise<Coin> {
    const id = typeof mint === 'string' ? mint : ''; await this.list(); if (!this.coins.has(id) && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(id) && Date.now() - this.loaded > 1500) await this.list(true);
    const coin = this.coins.get(id); if (!coin) throw problem('There is no such coin here.', 404); return coin;
  }
  /** All prices, at most every four seconds. When Solana doesn't answer, the last ones stay. */
  private async look() {
    if (Date.now() - this.looked < 4000 && this.solUsd) return;
    this.looking ??= (async () => {
      const refs = [...this.coins.values()].map(c => c.ref), sol = Date.now() - this.solAt > 20_000 ? readWorth(this.o.connection, [], () => 0).then(w => { this.solUsd = w.solUsd; this.solAt = Date.now(); }) : null, needed = refs.some(paired), middle = needed || Date.now() - this.centerAt > 20_000 ? loadCenter(this.o.connection).then(c => { this.center = c.price; this.raised = c.raised; this.centerAt = Date.now(); }, x => { if (needed && !this.center) throw x; }) : null, prices = refs.length ? (async () => { await middle; return readPrices(this.o.connection, refs, this.center || null); })() : null;
      const done = await Promise.allSettled([sol, prices, middle]); if (prices && done[1].status === 'fulfilled') { let n = 0; for (const [mint, p] of (await prices)) if (p) { const old = this.within.get(mint), c = this.coins.get(mint); this.caps.set(mint, p.capSol); this.within.set(mint, p.inParent); if (c && old && Math.abs(p.inParent / old - 1) > 1e-6 && n++ < 3) void this.read(c); } } // somebody traded it, maybe on another site
      if (done.some(d => d.status === 'rejected')) { console.error('Solana did not answer:', done.map(d => (d.status === 'rejected' ? String(d.reason).slice(0, 200) : '')).join(' ')); if (!this.solUsd) throw problem('Solana can’t be reached right now. Try again in a moment.', 503); } this.looked = Date.now();
    })().finally(() => { this.looking = null; }); await this.looking;
  }
  private async launchSol() { if (Date.now() - this.cost.at > 10 * MINUTE) { this.cost.at = Date.now(); this.cost.sol = await launchCost(this.o.connection, null).then(s => round((Number(s) - KEEPER_START_SOL) * 1000) / 1000, () => { this.cost.at = 0; return this.cost.sol; }); } return this.cost.sol; }
  private card(c: Coin) {
    const { card, ref } = c, start = START_CAP_SOL * this.solUsd, cap = this.caps.get(c.mint) ?? null, steps = stepsTo(POINTS[card.chosen.point], start).map(round);
    return {
      mint: c.mint, parent: ref.parent, name: card.name, ticker: card.ticker, picture: card.picture ? `/api/i/${card.picture}` : '', about: card.about, x: card.x, site: card.site, cap, launcher: c.launcher, keeper: null, at: c.at, who: 'human', how: null, crossed: null, slices: slicesAt(steps, cap === null ? null : cap * this.solUsd), average: null,
      point: POINTS[card.chosen.point], steps, mission: card.chosen.mission, silent: card.chosen.silent, seen: c.at, left: null, share: { human: 100, ai: 0, singularity: 0 }, sold: false, purse: null, mind: 'off', words: '',
    };
  }
  /** $SNGL itself, for its place on the Coins page. `cap` in SOL. */
  private official() { return this.center ? { cap: Number((this.center * WHOLE).toPrecision(7)), raised: this.raised } : null; }
  /** Changes with every new coin, so a page knows when its list is old. */
  private version() { return `${this.coins.size} ${Math.max(0, ...[...this.coins.values()].map(c => c.at))}`; }
  private async state() {
    await this.list(); const [, launchSol] = await Promise.all([this.look(), this.launchSol()]);
    return { fake: false, version: this.version(), center: null, solUsd: this.solUsd, startUsd: round(START_CAP_SOL * this.solUsd), launchSol, minutes: MINUTES, points: { early: POINTS.early, graduation: POINTS.graduation }, now: Date.now(), keeper: { sealed: 'off', code: '', model: '' }, held: { units: '0', usd: 0 }, official: this.official(), coins: [...this.coins.values()].map(c => this.card(c)), trades: this.news.slice(0, 20), log: [] };
  }
  /** Only what moves. Pages ask for this again and again, so it is small. */
  private async moves() { await this.list(); await this.look(); return { version: this.version(), solUsd: this.solUsd, official: this.official(), caps: Object.fromEntries([...this.coins.keys()].flatMap(m => { const v = this.caps.get(m); return v === undefined ? [] : [[m, Number(v.toPrecision(7))]]; })), trades: this.news.slice(0, 20) }; }

  // ---------------------------------------------------------------- who traded
  /** Reads the new trades of one coin from Solana, at most every five seconds, and only one of us at a time. */
  private read(coin: Coin): Promise<void> {
    const busy = this.reading.get(coin.mint); if (busy && busy.until > Date.now()) return busy.p; const p = this.fetch(coin).catch(x => console.error('Trades of', coin.mint, String(x).slice(0, 200))); this.reading.set(coin.mint, { until: Date.now() + 5000, p }); return p;
  }
  private async fetch(coin: Coin) {
    const { db, connection } = this.o, now = Date.now(), [mine] = await db.all('insert into @readers as r (mint, sig, busy) values ($1, null, $2) on conflict (mint) do update set busy = $2 where r.busy < $3 returning sig', [coin.mint, now + 25_000, now]); if (!mine) return;
    let last = mine.sig as string | null; const store: [string, unknown[]][] = [], found: News[] = [];
    try {
      const list = []; for (let before: string | undefined; ;) { const page = await connection.getSignaturesForAddress(new PublicKey(coin.ref.pool), { until: last ?? undefined, before, limit: 1000 }, 'confirmed'); list.push(...page); if (page.length < 1000 || list.length > 5000) break; before = page.at(-1)!.signature; }
      if (!list.length) return; await this.look(); const some = list.reverse().slice(0, 24); // the rest comes with the next look
      for (let i = 0; i < some.length; i += 6) {
        const part = some.slice(i, i + 6), txs = await Promise.all(part.map(s => (s.err ? null : connection.getTransaction(s.signature, ANY).then(t => t ?? undefined, x => { if (x?.code === -32015) return null; throw x; })))); let gap = false;
        for (const [n, s] of part.entries()) {
          const tx = txs[n]; if (tx === undefined && now - (s.blockTime ?? 0) * 1000 < 2 * MINUTE) { gap = true; break; } last = s.signature; const t = tx ? tradeFrom(tx, [coin.ref]) : null; if (!t || t.tokenAmount === '0') continue;
          // what one coin cost in this trade, without the 1% for the pool
          const at = (tx!.blockTime ?? Math.floor(now / 1000)) * 1000, unit = t.parentAmount === undefined ? 1 : t.parentPrice ?? this.center, paid = t.parentAmount === undefined ? Number(t.solAmount) / 1e9 : (Number(t.parentAmount) / 10 ** CENTER_DECIMALS) * unit, sol = paid * (t.side === 'buy' ? 0.99 : 1 / 0.99),
            // somebody who came with $SNGL and not with SOL: what that was worth
            lamports = t.solAmount === '0' ? String(Math.round(paid * 1e9)) : t.solAmount, usd = round((sol / (Number(t.tokenAmount) / 10 ** DECIMALS)) * WHOLE * this.solUsd);
          store.push(['insert into @trades (sig, mint, at, side, sol, tokens, trader, usd) values ($1, $2, $3, $4, $5, $6, $7, $8) on conflict do nothing', [s.signature, coin.mint, at, t.side, lamports, t.tokenAmount, t.trader, usd]]); found.push({ signature: s.signature, coin: coin.mint, trader: t.trader, side: t.side, sol: lamports, tokens: t.tokenAmount, at });
        } if (gap) break;
      }
    } finally { await db.many([...store, ['update @readers set sig = $2, busy = 0 where mint = $1', [coin.mint, last]]]); }
    if (found.length) { this.changed = Date.now(); this.news = [...found, ...this.news.filter(n => !found.some(f => f.signature === n.signature))].sort((a, b) => b.at - a.at).slice(0, 30); }
  }
  private async trades(coin: Coin) {
    await Promise.race([this.read(coin), nap(6000)]); const { db } = this.o, [list, [n]] = await Promise.all([db.all('select * from @trades where mint = $1 order by at desc limit 20', [coin.mint]), db.all('select count(*) as all, count(*) filter (where at > $2) as day, count(distinct trader) as people from @trades where mint = $1', [coin.mint, Date.now() - DAY])]);
    return { trades: list.map(newsOf), count: Number(n.all), people: Number(n.people), day: { trades: Number(n.day) } };
  }
  /** What the coin was worth in every trade, from its start on. */
  private async chart(coin: Coin) {
    await Promise.race([this.read(coin), nap(6000)]); await this.look(); const list = await this.o.db.all('select at, usd from (select at, usd from @trades where mint = $1 order by at desc limit 1500) t order by at', [coin.mint]), all = list.map(r => ({ at: Number(r.at), usd: Number(r.usd) }));
    return all.length < 1500 ? [{ at: Math.min(coin.at, all[0]?.at ?? coin.at), usd: round(START_CAP_SOL * this.solUsd) }, ...all] : all;
  }

  // ---------------------------------------------------------------- launching
  private links(b: Record<string, unknown>) {
    const text = (v: unknown, what: string, most: number) => (v === undefined || v === '' ? '' : label(v, what, most)), x = text(b.x, 'The X link', 60).replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//, '').replace(/^@/, ''); if (x && !/^\w{1,15}$/.test(x)) throw new ChainError('The X link should look like x.com/yourcoin.');
    let site = text(b.site, 'The website', 100); if (site) { try { const u = new URL(/^https?:\/\//.test(site) ? site : `https://${site}`); if (!u.hostname.includes('.') || u.username) throw 0; site = u.href; } catch { throw new ChainError('The website should look like yourcoin.com.'); } } return { x, site };
  }
  private async picture(b: Buffer) {
    const kind = KINDS.find(([, is]) => b.length > 64 && is(b)); if (!kind) throw new ChainError('The picture must be a PNG or WebP file.'); const [w, h] = kind[2](b); if (!w || !h || w > MOST_PIXELS || h > MOST_PIXELS) throw new ChainError(`The picture can be ${MOST_PIXELS} by ${MOST_PIXELS} at most.`);
    const { db } = this.o, name = `${hash(b).slice(0, 24)}.${kind[0]}`, now = Date.now(); await db.all('delete from @pictures where not kept and at < $1', [now - 2 * HOUR]); // of launches that never happened
    const [n] = await db.all('select count(*) as n from @pictures where not kept'); if (Number(n.n) >= MOST_WAITING) throw problem('Very busy right now. Launch without a picture, or try again in an hour.', 429);
    await db.all('insert into @pictures (name, data, at) values ($1, decode($2, \'base64\'), $3) on conflict (name) do update set at = $3', [name, b.toString('base64'), now]); return name;
  }
  private uri = (meta: string) => `${this.o.url}/m/${meta}`;
  private about(card: Card) { return { name: card.name, symbol: card.ticker, description: card.about, ...(card.picture && { image: `${this.o.url}/i/${card.picture}` }), ...(card.site && { external_url: card.site }), ...(card.x && { twitter: `https://x.com/${card.x}` }) }; }
  private async know(kind: Kind, mint: string, last: number, transactions: string[], position = '') {
    const now = Date.now(), rows = transactions.map((t, i): [string, unknown[]] => { const s = shape(VersionedTransaction.deserialize(Buffer.from(t, 'base64'))); return ['insert into @built (id, kind, mint, position, idx, last, until, shape) values ($1, $2, $3, $4, $5, $6, $7, $8)', [hash(s.id), kind, mint, position, i, last, now + 3 * MINUTE, JSON.stringify(s)]]; });
    await this.o.db.many([['delete from @built where until < $1', [now - 10 * MINUTE]], ...rows]);
  }
  private async keep(l: Launch, p: { card: Card; launcher: string; first: string; ticket: string }) {
    const plan: Plan = { ref: l.coin, card: p.card, first: p.first, last: l.lastValidBlockHeight, transactions: l.transactions, keys: l.keys, costSol: l.costSol, firstBuyOut: l.firstBuyOut };
    await this.o.db.all('insert into @plans (mint, ticket, position, launcher, plan, at) values ($1, $2, $3, $4, $5, $6) on conflict (mint, ticket) do update set position = $3, plan = $5, at = $6', [l.coin.mint, p.ticket, l.coin.position, p.launcher, JSON.stringify(plan), Date.now()]);
    await this.know('launch', l.coin.mint, l.lastValidBlockHeight, l.transactions, l.coin.position); return this.ready(plan, p.ticket);
  }
  private ready = (p: Plan, ticket: string) => ({ mint: p.ref.mint, ticket, transactions: p.transactions, costSol: p.costSol, firstBuySol: p.first, firstBuyOut: p.firstBuyOut });
  private async launch(b: Record<string, unknown>) {
    const text = coinText(b), launcher = key(b.payer, 'The wallet').toBase58(), wrong = unfit(text.name) ?? unfit(text.ticker) ?? (text.about && unfit(text.about)); if (wrong) throw new ChainError(`The name has ${wrong} in it. Pick another one.`);
    if ((OURS.test(text.ticker) || OURS.test(text.name.toUpperCase().replace(/[^A-Z]/g, ''))) && launcher !== this.o.house) throw new ChainError('This name is kept for the coin of Singularity itself. Pick another one.');
    const chosen = choicesOf(b); if (chosen.point === 'dayone') throw new ChainError('Day one opens when the AI part runs. Choose a later moment.'); const picture = b.picture ? String(b.picture) : ''; if (picture && !(/^[a-f0-9]{24}\.(png|webp)$/.test(picture) && (await this.o.db.all('select 1 from @pictures where name = $1', [picture])).length)) throw new ChainError('Upload the picture again.');
    const card: Card = { ...text, picture, ...this.links(b), meta: `${randomBytes(8).toString('hex')}.json`, chosen }, first = b.firstBuySol === undefined || b.firstBuySol === '' ? '0' : String(b.firstBuySol);
    const l = await buildLaunch(this.o.connection, { payer: launcher, keeper: null, mint: Keypair.generate(), name: card.name, ticker: card.ticker, uri: this.uri(card.meta), parent: null, center: true, route: [], firstBuySol: first, ...chosen }); return this.keep(l, { card, launcher, first, ticket: randomBytes(16).toString('hex') });
  }
  /** Carries on with a launch that stopped halfway. */
  private async resume(mint: string, b: Record<string, unknown>) {
    const opened = { mint, open: true, transactions: [], costSol: '0', firstBuySol: '0', firstBuyOut: '0' }; await this.list(); if (this.coins.has(mint) || (await this.open(mint))) return opened;
    const plans = await this.o.db.all('select * from @plans where mint = $1', [mint]), p = plans[0]; if (!p) throw new ChainError('There is no such launch here.'); if (b.payer !== p.launcher) throw new ChainError('Only the wallet that started this launch can finish it.');
    // anybody can ask this in the launcher's name. Without his ticket they get a plan of their own, which only he can sign
    const mine = plans.find(x => x.ticket === b.ticket), ticket = (mine?.ticket as string) ?? randomBytes(16).toString('hex'), { card, first } = p.plan as Plan, { connection } = this.o; if (this.making.has(ticket)) throw new ChainError('This launch is being prepared right now.'); this.making.add(ticket);
    try {
      if (mine && (await connection.getBlockHeight('confirmed')) <= (mine.plan as Plan).last) { const old = mine.plan as Plan; await this.know('launch', mint, old.last, old.transactions, old.ref.position); return this.ready(old, ticket); }
      const l = await resumeLaunch(connection, { payer: p.launcher, keeper: null, mint, parent: null, center: paired((p.plan as Plan).ref), route: [], firstBuySol: first, ...card.chosen }).catch(x => { throw !/never made/.test(String(x?.message)) ? x : new ChainError(plans.some(y => y.sent === 2) ? 'The network is behind right now. Try again in a moment.' : 'The first try never started, so no coin was made. Press Launch to make a fresh one.'); });
      return await this.keep(l, { card, launcher: p.launcher, first, ticket });
    } finally { this.making.delete(ticket); }
  }
  /** Lists a coin once its pool is really open and its supply is locked in it. It believes only what is on Solana. */
  private async open(mint: string): Promise<Coin | null> {
    const { db, connection } = this.o, plans = await db.all('select * from @plans where mint = $1 and sent > 0', [mint]); if (!plans.length) return null; const refs = plans.map(p => (p.plan as Plan).ref), here = await arrived(connection, refs);
    for (const [i, p] of plans.entries()) if (here[i]) {
      const { ref, card } = p.plan as Plan; if (!(await isLive(connection, ref, { name: card.name, ticker: card.ticker, chosen: card.chosen }))) continue; const coin: Coin = { mint, at: Date.now(), launcher: p.launcher, ref, card };
      await db.many([['insert into @coins (mint, at, launcher, ref, card) values ($1, $2, $3, $4, $5) on conflict do nothing', [mint, coin.at, coin.launcher, JSON.stringify(ref), JSON.stringify(card)]], ['update @pictures set kept = true where name = $1', [card.picture]], ['delete from @plans where mint = $1', [mint]]]);
      this.changed = Date.now(); this.coins.set(mint, coin); this.looked = 0; await this.look().catch(() => {}); return coin;
    } return null;
  }
  /** Launches whose page was closed before we heard that they worked. */
  private lost = async () => { for (const r of await this.o.db.all('select distinct mint from @plans where sent > 0 and at > $1 limit 20', [Date.now() - 7 * DAY])) await this.open(r.mint).catch(() => null); };

  // ---------------------------------------------------------------- passing on
  /** Only transactions that were prepared here. A wallet may add its own safety checks, and nothing else. A launch gets the signatures of its new accounts here, after the wallet's. */
  private async check(base64: unknown): Promise<Known> {
    let tx: VersionedTransaction, now: Shape; try { tx = VersionedTransaction.deserialize(Buffer.from(String(base64), 'base64')); now = shape(tx); } catch { throw new ChainError('That is not a transaction.'); }
    const known = (await this.o.db.all('select * from @built where id = $1 and until > $2', [hash(now.id), Date.now()])).find(r => guarded(r.shape as Shape, now)); if (!known) throw new ChainError('This took too long, or your wallet changed something. Try again.'); if (!signed(tx)) throw new ChainError('The wallet did not sign it.');
    if (known.kind === 'launch') { const [p] = await this.o.db.all('select plan from @plans where mint = $1 and position = $2', [known.mint, known.position]); cosign(tx, (p?.plan as Plan | undefined)?.keys ?? []); }
    return { raw: tx.serialize(), signature: bs58.encode(tx.signatures[0]), kind: known.kind, mint: known.mint, position: known.position, index: known.idx, last: Number(known.last) };
  }
  private async send(b: Record<string, unknown>) {
    if (!Array.isArray(b.transactions) || !b.transactions.length || b.transactions.length > 4) throw new ChainError('That is not a valid request.');
    const list = await Promise.all(b.transactions.map(t => this.check(t))), { kind, mint, position } = list[0]; if (list.some(t => t.mint !== mint || t.kind !== kind || t.position !== position)) throw new ChainError('These transactions do not belong together.'); if (list.some((t, i) => t.index !== i)) throw new ChainError('It has to be sent from its first transaction on.');
    const lock = `${kind} ${kind === 'launch' ? mint : list[0].signature}`, once = kind !== 'launch'; for (let w; (w = this.sending.get(lock)); ) { const r = await w.catch(x => { if (once) throw x; }); if (once) return r; }
    const run = this.carry(list); this.sending.set(lock, run); try { return await run; } finally { this.sending.delete(lock); }
  }
  private async carry(list: Known[]) {
    const { kind, mint, position, signature } = list[0], { connection: c, db } = this.o;
    if (kind === 'collect') { await deliver(c, list[0], 'Nothing was collected.'); return { signature }; }
    if (kind === 'trade') { await deliver(c, list[0], 'Nothing was traded.'); const coin = await this.coin(mint), t = await parseTrade(c, signature, [coin.ref]).catch(() => null); this.shared.delete(mint); this.looked = 0; this.reading.delete(mint); await Promise.race([this.read(coin), nap(5000)]); return { signature, ...(t && { sol: t.solAmount, tokens: t.tokenAmount }) }; }
    const set = (sent: number) => db.all('update @plans set sent = greatest(sent, $3) where mint = $1 and position = $2', [mint, position, sent]), last = list.at(-1)!, again = 'Press the button again to go on. The coin itself may be made already, and then all of it is in your wallet.', known = this.coins.get(mint); if (known) return { signature: last.signature, coin: this.card(known) };
    // written down before anything is sent: whatever happens to us now, this launch can be found again
    this.changed = Date.now(); await set(1); for (const t of list.slice(0, -1)) { await deliver(c, t, again); await set(2); } if (list.length > 1) await slots(c);
    await deliver(c, last, `The pool is not open. ${again}`).catch(async x => { if (x.refused) await db.all("update @plans set plan = jsonb_set(plan, '{last}', '0') where mint = $1 and position = $2", [mint, position]); throw x; }); await set(2);
    let coin: Coin | null = null; for (let i = 0; !coin && i < 20; i++) { coin = await this.open(mint).catch(() => null); if (!coin) await nap(600); } return { signature: last.signature, coin: coin && this.card(coin) };
  }

  // ---------------------------------------------------------------- answering
  private limit(ip: string, what: string) {
    const rules = LIMITS[what], k = `${ip} ${what}`, now = Date.now(), last = (l: number[] | undefined, s: number) => (l ?? []).filter(x => x > now - s * 1000), mine = last(this.used.get(k), rules.at(-1)![1]); if (this.used.size > 20_000) this.used.clear();
    for (const [most, s] of rules) if (last(mine, s).length >= most) throw problem(`Too many requests from your connection. Try again in ${s > 60 ? 'an hour' : 'a minute'}.`, 429); mine.push(now); this.used.set(k, mine); if (!TOTAL[what]) return;
    const [most, anyway] = TOTAL[what], all = last(this.used.get(`all ${what}`), 60); if (all.length >= most && last(mine, 60).length > anyway) throw problem('Very busy right now. Try again in a moment.', 429); all.push(now); this.used.set(`all ${what}`, all);
  }
  private slippage(v: unknown) { if (v === undefined) return 500; if (!Number.isInteger(v) || (v as number) < 10 || (v as number) > 5000) throw new ChainError('Slippage must be between 0.1% and 50%.'); return v as number; }
  /** Everybody who looks at the same coin shares one look for three seconds. Building a trade always looks again. */
  private pools(coin: Coin) { const old = this.shared.get(coin.mint); if (old && old.until > Date.now()) return old.pools; const pools = Promise.all([loadRoute(this.o.connection, [coin.ref], []), paired(coin.ref) ? loadCenter(this.o.connection) : null]).then(([r, center]) => ({ pools: r.pools, center })), fresh = { until: Date.now() + 3000, pools }; this.shared.set(coin.mint, fresh); pools.catch(() => { if (this.shared.get(coin.mint) === fresh) this.shared.delete(coin.mint); }); return pools; }
  private async wallet(address: unknown, near: string | null) {
    const who = key(address, 'The wallet'), owner = who.toBase58(); await this.list(); const mints = near && this.coins.has(near) ? [near] : [];
    const [sol, { amounts }, halves] = await Promise.all([this.o.connection.getBalance(who, 'confirmed'), mints.length ? balances(this.o.connection, mints.map(mint => ({ mint, owner }))) : { amounts: [] as bigint[] }, this.o.db.all('select distinct on (mint) mint, plan->\'card\' as card from @plans where launcher = $1 and sent = 2', [owner])]);
    return { sol: String(sol), coins: Object.fromEntries(mints.flatMap((m, i) => (amounts[i] ? [[m, String(amounts[i])]] : []))), halves: halves.filter(h => !this.coins.has(h.mint)).map(h => ({ mint: h.mint, name: h.card.name, ticker: h.card.ticker })) };
  }
  private async file(folder: string, name: string) {
    const none = problem('There is nothing here.', 404), head = { 'access-control-allow-origin': '*', 'x-content-type-options': 'nosniff' }; if (!/^[a-f0-9]{16,24}\.(png|webp|json)$/.test(name)) throw none;
    if (folder === 'i') { const [r] = await this.o.db.all("select encode(data, 'base64') as data from @pictures where name = $1", [name]); if (!r) throw none; return new Response(Buffer.from(r.data, 'base64'), { headers: { ...head, 'content-type': `image/${name.split('.')[1]}`, 'cache-control': 'public, max-age=31536000, immutable' } }); }
    await this.list(); const known = [...this.coins.values()].find(c => c.card.meta === name)?.card ?? (await this.o.db.all("select card from (select card from @coins where not hidden union all select plan->'card' as card from @plans) t where card->>'meta' = $1 limit 1", [name]))[0]?.card; if (!known) throw none;
    return new Response(JSON.stringify(this.about(known as Card)), { headers: { ...head, 'content-type': 'application/json', 'cache-control': 'public, max-age=300, s-maxage=86400' } });
  }

  async answer(req: Request, way: string[], from: string): Promise<Response> {
    const at = `${req.method} /${way[0] ?? ''}`, ip = visitor(from), url = new URL(req.url);
    try {
      const body = async (most: number) => { const b = Buffer.from(await req.arrayBuffer()); if (b.length > most) throw problem('That is too large.', 413); return b; }, read = async () => { let v: unknown; try { v = JSON.parse((await body(24_000)).toString()); } catch (x) { if (x instanceof ChainError) throw x; } if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ChainError('That is not a valid request.'); return v as Record<string, unknown>; };
      if (req.method === 'GET') this.limit(ip, 'read');
      switch (at) {
        case 'GET /i': case 'GET /m': return await this.file(way[0], way[1] ?? '');
        case 'GET /state': return json(await this.state(), { keep: 4 });
        case 'GET /now': return json(await this.moves(), { keep: 4 });
        case 'GET /coin': return json(await this.trades(await this.coin(way[1])), { keep: 4 });
        case 'GET /chart': return json(await this.chart(await this.coin(way[1])), { keep: 4 });
        case 'GET /fees': { const f = await pendingFees(this.o.connection, [(await this.coin(way[1])).ref]); return json(paired((await this.coin(way[1])).ref) ? { sngl: String(f.parent) } : { sol: String(f.parent) }, { keep: 10 }); }
        case 'GET /wallet': this.limit(ip, 'wallet'); return json(await this.wallet(way[1], url.searchParams.get('with')));
        case 'GET /health': { await this.lost(); await this.list(true); this.looked = 0; await this.look(); return json({ ok: true, coins: this.coins.size, solUsd: this.solUsd }, { keep: 30 }); }
        case 'GET /log': case 'GET /talk': return json([], { keep: 60 });
        case 'POST /picture': this.limit(ip, 'picture'); return json({ picture: await this.picture(await body(MOST_BYTES)) });
        case 'POST /quote': { this.limit(ip, 'quote'); const b = await read(); return json(await quote({ ...(await this.pools(await this.coin(b.coin))), side: b.side as Side, amount: b.amount as string, slippageBps: this.slippage(b.slippageBps) })); }
        case 'POST /trade': { this.limit(ip, 'build'); const b = await read(), coin = await this.coin(b.coin), t = await buildTrade(this.o.connection, { payer: b.payer as string, route: [coin.ref], side: b.side as Side, amount: b.amount as string, slippageBps: this.slippage(b.slippageBps), atLeast: b.atLeast as string | undefined }); await this.know('trade', coin.mint, t.lastValidBlockHeight, [t.transaction]); return json(t); }
        case 'POST /collect': { this.limit(ip, 'build'); const b = await read(), coin = await this.coin(b.coin), t = await buildCollect(this.o.connection, coin.ref, String(b.payer)); await this.know('collect', coin.mint, t.lastValidBlockHeight, [t.transaction]); return json(t); }
        case 'POST /launch': { this.limit(ip, 'launch'); const b = await read(); return json(way[1] ? await this.resume(way[1], b) : await this.launch(b)); }
        case 'POST /talk': throw new ChainError('It can’t answer yet. The AI part is in development.');
        case 'POST /send': this.limit(ip, 'build'); return json(await this.send(await read()));
        default: throw problem('There is nothing here.', 404);
      }
    } catch (x) {
      const known = x instanceof ChainError, e = x as { status?: number; moved?: boolean; refused?: boolean; message?: string }; if (!known) console.error(at, String((x as Error)?.stack ?? x).slice(0, 700));
      return json({ error: known ? e.message : way[0] === 'send' ? 'Something went wrong on our side while sending it. Look at your wallet before you try again.' : 'Something went wrong on our side. Nothing was spent. Try again.', ...(e.moved && { moved: true }), ...(e.refused && { refused: true }) }, { status: e.status ?? (known ? 400 : 500) });
    }
  }
}
const coinOf = (r: Row): Coin => ({ mint: r.mint, at: Number(r.at), launcher: r.launcher, ref: r.ref, card: r.card }), newsOf = (r: Row): News => ({ signature: r.sig, coin: r.mint, trader: r.trader, side: r.side, sol: r.sol, tokens: r.tokens, at: Number(r.at) });
