import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readdirSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { Keypair, PublicKey, VersionedTransaction, type Connection } from '@solana/web3.js';
import bs58 from 'bs58';
import type { Letter, SealedPlan } from '../chain/entry.ts';
import { choicesOf, coinText, key, label } from '../chain/input.ts';
import { buildLaunch, resumeLaunch, type Launch } from '../chain/launch.ts';
import { loadRoute, type LivePool } from '../chain/pool.ts';
import { balances } from '../chain/read.ts';
import { buildTrade, quote } from '../chain/trade.ts';
import { POINTS } from '../chain/rules.ts';
import { cosign } from '../chain/tx.ts';
import { ChainError, type Side } from '../chain/types.ts';
import { KINDS, guarded, shape, signed, visitor, type Kind, type Shape } from './common.ts';
import { deliver, slots } from './deliver.ts';
import { Desk } from './desk.ts';
export { guarded, shape, visitor };
import type { Door } from './door.ts';
import type { Card, Coin, Prepared, Store } from './store.ts';
import type { View } from './view.ts';
import type { Watch } from './watch.ts';

const nap = (ms: number) => new Promise(done => setTimeout(done, ms)), hash = (b: Uint8Array) => createHash('sha256').update(b).digest('hex'), newTicket = () => randomBytes(16).toString('hex');
const MOST_PIXELS = 1024, MOST_BYTES = 700_000, MOST_FILES = 2e9, HOUR = 3_600_000;
/** How many in how many seconds, per visitor. "look" is a quote that needs a fresh look at the pools; most don't, see `pools`. */
const LIMITS: Record<string, [number, number][]> = { read: [[240, 60]], quote: [[300, 60]], look: [[120, 60], [900, 3600]], build: [[40, 60], [600, 3600]], launch: [[8, 60], [40, 3600]], picture: [[30, 3600]], money: [[6, 60]], file: [[900, 60]], wallet: [[60, 60], [600, 3600]], stream: [[40, 60]], edit: [[10, 60], [60, 3600]], ask: [[6, 60], [40, 3600]], keeper: [[1200, 60]] };
/** And all visitors together, per minute. The second number is what everybody gets in any case: whatever somebody floods, others can still buy, sell and launch. */
const TOTAL: Record<string, [number, number]> = { look: [900, 15], wallet: [900, 10], launch: [60, 3], picture: [200, 3], ask: [300, 3] };

export type Options = { connection: Connection; store: Store; watch: Watch; view: View; /** our way to the keeper. Without it nothing can launch */ door: Door; data: string; url: string; site: string; fake: boolean; /** the only wallet that may open the center */ center?: string; /** how many of our own proxies stand in front */ proxies?: number; /** a secret only our website and the keeper send along. Whoever comes without it can write any address into a request, so all of them together count as one visitor */ front?: string; /** only on the practice market: lets time pass there */ skip?: (seconds: number) => Promise<void> };
type Page = { res: ServerResponse; ip: string };

/** The website talks to this. It never sees a private key: it prepares transactions, the wallet signs them, and it passes them on. */
export class Http {
  private pages = new Set<Page>(); private built = new Map<string, { kind: Kind; mint: string; position: string; /** which one of its launch */ index: number; until: number; last: number; shape: Shape }>(); private making = new Set<string>(); private files = 0; private used = new Map<string, number[]>(); private sending = new Map<string, Promise<unknown>>(); private shared = new Map<string, { prices: string; until: number; pools: Promise<LivePool[]> }>();
  readonly server = createServer((req, res) => void this.answer(req, res)); private beat = setInterval(() => { for (const p of this.pages) p.res.write(': still here\n\n'); this.tidy(); }, 20_000); private broom = setInterval(() => this.sweep(), HOUR / 4);
  private o: Options; private desk: Desk;
  constructor(o: Options) { this.o = o; this.desk = new Desk({ ...o, say: (kind, data) => this.say(kind, data), links: b => this.links(b), describe: (card, name) => this.meta(card, name).keep() }); for (const d of ['i', 'm']) mkdirSync(join(o.data, d), { recursive: true }); this.sweep(); }

  /** how many pages are open right now */
  get visitors() { return this.pages.size; }
  stop() { clearInterval(this.beat); clearInterval(this.broom); for (const p of this.pages) p.res.end(); this.server.closeAllConnections(); this.server.close(); }
  private tidy() { const now = Date.now(); for (const [k, b] of this.built) if (b.until < now) this.built.delete(k); for (const [k, t] of this.used) if (t[t.length - 1] < now - LIMITS[k.split(' ').at(-1)!].at(-1)![1] * 1000) this.used.delete(k); for (const [k, s] of this.shared) if (s.until < now) this.shared.delete(k); }

  /** Pictures and texts of launches that never happened are thrown away after an hour. */
  private sweep() {
    const old = Date.now() - HOUR, needed = this.o.store.tidy(old); this.files = 0;
    for (const d of ['i', 'm']) for (const name of readdirSync(join(this.o.data, d))) { const path = join(this.o.data, d, name), { size, mtimeMs } = statSync(path); if (needed.has(name) || mtimeMs > old) this.files += size; else unlinkSync(path); }
  }
  private write(folder: string, name: string, b: Buffer | string) { if (folder === 'i' && this.files > MOST_FILES) throw new ChainError('No room for new pictures right now. Try again later.'); writeFileSync(join(this.o.data, folder, name), b); this.files += b.length; }

  /** Everything the watcher sees. */
  hear(kind: string, data: unknown) { if (kind !== 'look') return this.say(kind, data); this.o.view.draw(this.o.store.coins.keys()); const score = this.o.view.news(); if (score) this.say('score', score); }
  /** News for every open page. */
  say(kind: string, data: unknown) {
    const text = `event: ${kind}\ndata: ${JSON.stringify(kind === 'coin' ? this.o.view.card(data as Coin) : data)}\n\n`;
    for (const p of this.pages) if (p.res.writableLength > 1_000_000) p.res.destroy(); else p.res.write(text);
  }

  private ip(req: IncomingMessage) { const { front } = this.o, sum = (t: string) => createHash('sha256').update(t).digest(); if (front && !timingSafeEqual(sum(String(req.headers['x-front'] ?? '')), sum(front))) return 'direct'; const n = this.o.proxies ?? 0, f = String(req.headers['x-forwarded-for'] ?? '').split(',').map(x => x.trim()); return visitor((n && f.at(-n)) || req.socket.remoteAddress || '?'); }
  private limit(req: IncomingMessage, what: string) {
    const rules = LIMITS[what], k = `${this.ip(req)} ${what}`, now = Date.now(), last = (list: number[] | undefined, seconds: number) => (list ?? []).filter(x => x > now - seconds * 1000), t = last(this.used.get(k), rules.at(-1)![1]), full = (why: string) => Object.assign(new ChainError(why), { status: 429 });
    for (const [most, seconds] of rules) if (last(t, seconds).length >= (this.o.fake ? most * 20 : most)) throw full(`Too many requests from your connection. Try again in ${seconds > 60 ? 'an hour' : 'a minute'}.`);
    t.push(now); this.used.set(k, t); if (!TOTAL[what] || this.o.fake) return;
    const [most, anyway] = TOTAL[what], all = last(this.used.get(`all ${what}`), 60); if (all.length >= most && last(t, 60).length > anyway) throw full('Very busy right now. Try again in a moment.'); all.push(now); this.used.set(`all ${what}`, all);
  }
  private async body(req: IncomingMessage, most: number) { const parts: Buffer[] = []; let n = 0; for await (const p of req) { n += p.length; if (n > most) throw Object.assign(new ChainError('That is too large.'), { status: 413 }); parts.push(p); } return Buffer.concat(parts); }
  private async json(req: IncomingMessage) { let v: unknown; const b = await this.body(req, 24_000); try { v = JSON.parse(b.toString()); } catch { /* below */ } if (!v || typeof v !== 'object' || Array.isArray(v)) throw new ChainError('That is not a valid request.'); return v as Record<string, unknown>; }

  private async answer(req: IncomingMessage, res: ServerResponse) {
    let url: URL; try { url = new URL(`http://x${(req.url ?? '/').replace(/^\/*/, '/')}`); } catch { res.writeHead(400); return void res.end(); }
    const way = url.pathname.split('/').filter(Boolean); res.setHeader('Access-Control-Allow-Origin', this.o.site); res.setHeader('Vary', 'Origin'); res.setHeader('X-Content-Type-Options', 'nosniff');
    const send = (v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); };
    try {
      if (req.method === 'OPTIONS') { res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Max-Age': '86400' }); return void res.end(); }
      const at = `${req.method} /${way[0] ?? ''}`;
      if (at === 'GET /i' || at === 'GET /m') { this.limit(req, 'file'); return await this.file(way[0], way[1] ?? '', res); }
      if (at === 'GET /stream') { this.limit(req, 'stream'); return this.stream(req, res); }
      // the keeper asks for these. They are not secret, but there are many of them
      if (['GET /coins', 'GET /signs', 'GET /lines', 'GET /questions'].includes(at)) { this.limit(req, 'keeper'); const { store } = this.o; return send(way[0] === 'coins' ? [...store.coins.values()].map(c => ({ ref: c.ref, about: c.about, asks: store.unanswered(c.mint, this.o.view.time() - 172_800).length })) : way[0] === 'signs' ? store.signs() : way[0] === 'lines' ? store.lines(this.coin(way[1]).mint) : this.desk.questions(way[1])); }
      if (req.method === 'GET') this.limit(req, 'read');
      if (at === 'GET /health') { const ago = Math.round((Date.now() - this.o.watch.seen) / 1000), ok = ago < 120; return send({ ok, market: this.o.watch.seen ? `read ${ago} s ago` : 'not read yet', keeper: (await this.o.door.proof()) ? 'answers' : 'does not answer', coins: this.o.store.coins.size }, ok ? 200 : 503); }
      if (at === 'GET /state') return send(await this.o.view.state());
      if (at === 'GET /log') return send(this.o.store.log(this.coin(way[1]).mint, 200));
      if (at === 'GET /talk') return send(this.o.store.talk(this.coin(way[1]).mint, 60));
      if (at === 'GET /chart') return send(this.o.view.chart(this.coin(way[1]).mint));
      if (at === 'GET /seal') { const p = await this.o.door.proof(); if (!p) throw Object.assign(new ChainError('The keeper does not answer right now. Try again in a moment.'), { status: 503 }); return send(p); }
      if (at === 'POST /take') { this.limit(req, 'quote'); const b = await this.json(req); return send(await this.o.door.take(this.coin(b.coin).mint)); }
      if (at === 'POST /entry') { this.limit(req, 'keeper'); return send(await this.desk.entry(await this.json(req) as unknown as Letter)); }
      if (at === 'POST /plan') { this.limit(req, 'keeper'); return send(await this.desk.plan(await this.json(req) as unknown as SealedPlan)); }
      if (at === 'POST /edit') { this.limit(req, 'edit'); return send(this.desk.edit(await this.json(req))); }
      if (at === 'POST /here') { this.limit(req, 'edit'); return send(this.desk.here(await this.json(req))); }
      if (at === 'POST /ask') { this.limit(req, 'ask'); return send(await this.desk.ask(await this.json(req))); }
      if (at === 'GET /coin') { const coin = this.coin(way[1]); void this.o.watch.recount(coin.mint).catch(() => {}); return send(this.o.view.coin(coin)); }
      if (at === 'GET /wallet') { this.limit(req, 'wallet'); return send(await this.wallet(way[1], url.searchParams.get('with'))); }
      if (at === 'POST /picture') { this.limit(req, 'picture'); return send({ picture: this.picture(await this.body(req, MOST_BYTES)) }); }
      if (at === 'POST /quote') { this.limit(req, 'quote'); const b = await this.json(req); return send(await quote({ pools: await this.pools(req, b.coin), side: b.side as Side, amount: b.amount as string, slippageBps: this.slippage(b.slippageBps) })); }
      if (at === 'POST /trade') { this.limit(req, 'build'); const b = await this.json(req), route = this.route(b.coin), t = await buildTrade(this.o.connection, { payer: b.payer as string, route, side: b.side as Side, amount: b.amount as string, slippageBps: this.slippage(b.slippageBps), atLeast: b.atLeast as string | undefined }); this.know(t.transaction, 'trade', b.coin as string, t.lastValidBlockHeight); return send(t); }
      if (at === 'POST /launch') { this.limit(req, 'launch'); return send(await this.launch(await this.json(req), way[1])); }
      if (at === 'POST /skip' && this.o.fake && this.o.skip) { this.limit(req, 'money'); const { seconds } = await this.json(req); if (!Number.isInteger(seconds) || (seconds as number) < 1 || (seconds as number) > 40 * 86_400) throw new ChainError('That is not a valid request.'); await this.o.skip(seconds as number); await this.o.watch.averages(); this.o.watch.soon(); return send({ now: this.o.view.time() }); }
      if (at === 'POST /send') { this.limit(req, 'build'); return send(await this.pass(await this.json(req))); }
      if (at === 'POST /money' && this.o.fake) { this.limit(req, 'money'); const b = await this.json(req), to = key(b.wallet, 'The wallet'); await this.o.connection.requestAirdrop(to, 10e9); for (let i = 0; i < 40 && !(await this.o.connection.getBalance(to)); i++) await nap(150); return send(await this.wallet(to.toBase58(), null)); }
      send({ error: 'There is nothing here.' }, 404);
    } catch (x) {
      const known = x instanceof ChainError; if (!known) console.error(req.method, way[0], String((x as Error)?.stack ?? x).slice(0, 700));
      if (!req.complete) res.setHeader('connection', 'close'); // it was too large, and the rest of it is still on its way
      if (!res.headersSent) send({ error: known ? x.message : way[0] === 'send' ? 'Something went wrong on our side while sending it. Look at your wallet before you try again.' : 'Something went wrong on our side. Nothing was spent. Try again.', ...((x as { moved?: boolean })?.moved && { moved: true }), ...((x as { refused?: boolean })?.refused && { refused: true }) }, (x as { status?: number }).status ?? (known ? 400 : 500)); else res.end();
    }
  }

  // reading
  private coin(mint: unknown): Coin { const coin = typeof mint === 'string' ? this.o.store.coins.get(mint) : undefined; if (!coin) throw Object.assign(new ChainError('There is no such coin here.'), { status: 404 }); return coin; }
  private route(mint: unknown) { return this.o.store.route(this.coin(mint).mint).map(coin => coin.ref); }
  /** The pools on the way to a coin, for a quote. Everybody who looks at the same coin shares one look, until a price on the way changes, for three seconds at most. Building a trade always looks again. */
  private pools(req: IncomingMessage, mint: unknown) {
    const route = this.route(mint), id = route.at(-1)!.mint, prices = route.map(coin => this.o.watch.caps.get(coin.mint)).join(), known = this.shared.get(id); if (known && known.prices === prices && known.until > Date.now()) return known.pools;
    this.limit(req, 'look'); const pools = loadRoute(this.o.connection, route, []).then(r => r.pools), fresh = { prices, until: Date.now() + 3000, pools }; this.shared.set(id, fresh); pools.catch(() => { if (this.shared.get(id) === fresh) this.shared.delete(id); }); return pools;
  }
  private slippage(v: unknown) { if (v === undefined) return 500; if (!Number.isInteger(v) || (v as number) < 10 || (v as number) > 5000) throw new ChainError('Slippage must be between 0.1% and 50%.'); return v as number; }
  /** What a wallet has: SOL, the coins we saw it get, and the one it looks at. Never a question about all its accounts, some wallets have millions. */
  private async wallet(address: unknown, looksAt: string | null) {
    const owner = key(address, 'The wallet').toBase58(), { store, connection } = this.o, mints = [...new Set([...(looksAt && store.coins.has(looksAt) ? [looksAt] : []), ...store.heldBy(owner, 90)])];
    const [sol, { amounts }] = await Promise.all([connection.getBalance(key(owner, 'The wallet'), 'confirmed'), mints.length ? balances(connection, mints.map(mint => ({ mint, owner }))) : { amounts: [] }]);
    return { sol: String(sol), coins: Object.fromEntries(mints.flatMap((mint, i) => (amounts[i] ? [[mint, String(amounts[i])]] : []))), halves: store.halves(owner) };
  }
  private stream(req: IncomingMessage, res: ServerResponse) {
    const ip = this.ip(req); if ([...this.pages].filter(p => p.ip === ip).length >= 24) throw Object.assign(new ChainError('Too many open pages.'), { status: 429 });
    const page: Page = { res, ip }; res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', 'x-accel-buffering': 'no' }); res.write('retry: 2000\n\n');
    this.pages.add(page); this.o.watch.soon(); req.on('close', () => this.pages.delete(page));
  }
  private async file(folder: string, name: string, res: ServerResponse) {
    if (!/^[a-z0-9]{8,64}\.(png|webp|json)$/.test(name)) throw Object.assign(new ChainError('There is nothing here.'), { status: 404 });
    let b: Buffer; try { b = await readFile(join(this.o.data, folder, name)); } catch { throw Object.assign(new ChainError('There is nothing here.'), { status: 404 }); }
    const type = name.endsWith('json') ? 'application/json' : `image/${name.split('.')[1]}`; res.writeHead(200, { 'content-type': type, 'cache-control': folder === 'i' ? 'public, max-age=31536000, immutable' : 'public, max-age=300', 'Access-Control-Allow-Origin': '*' }); res.end(b);
  }

  // launching
  private picture(b: Buffer) {
    const kind = KINDS.find(([, is]) => b.length > 64 && is(b)); if (!kind) throw new ChainError('The picture must be a PNG or WebP file.'); const [w, h] = kind[2](b); if (!w || !h || w > MOST_PIXELS || h > MOST_PIXELS) throw new ChainError(`The picture can be ${MOST_PIXELS} by ${MOST_PIXELS} at most.`);
    const name = `${hash(b).slice(0, 24)}.${kind[0]}`; this.write('i', name, b); return name;
  }
  private cardOf(b: Record<string, unknown>): Omit<Card, 'meta' | 'chosen'> {
    const picture = b.picture ? String(b.picture) : ''; if (picture && !/^[a-f0-9]{24}\.(png|webp)$/.test(picture)) throw new ChainError('Upload the picture again.');
    return { ...coinText(b), picture, ...this.links(b) };
  }
  private links(b: Record<string, unknown>) {
    const text = (v: unknown, what: string, most: number) => (v === undefined || v === '' ? '' : label(v, what, most));
    const x = text(b.x, 'The X link', 60).replace(/^(https?:\/\/)?(www\.)?(x|twitter)\.com\//, '').replace(/^@/, ''); if (x && !/^\w{1,15}$/.test(x)) throw new ChainError('The X link should look like x.com/yourcoin.');
    let site = text(b.site, 'The website', 100); if (site) { try { const u = new URL(/^https?:\/\//.test(site) ? site : `https://${site}`); if (!u.hostname.includes('.') || u.username) throw 0; site = u.href; } catch { throw new ChainError('The website should look like yourcoin.com.'); } }
    return { x, site };
  }
  /** Without a mint: a new launch. With one: carry on with a launch that stopped halfway. */
  private async launch(b: Record<string, unknown>, mint?: string) {
    const { store, connection } = this.o, ready = (p: Prepared) => { p.made.transactions.forEach((t, i) => this.know(t, 'launch', p.ref.mint, p.last, p.ref.position, i)); return { mint: p.ref.mint, ticket: p.ticket, transactions: p.made.transactions, costSol: p.made.costSol, firstBuySol: p.first, firstBuyOut: p.made.firstBuyOut }; };
    const keep = (l: Launch, p: Pick<Prepared, 'card' | 'launcher' | 'first' | 'ticket'>) => { const { card, launcher, first, ticket } = p, plan: Prepared = { card, launcher, first, ticket, ref: l.coin, last: l.lastValidBlockHeight, made: { transactions: l.transactions, keys: l.keys, costSol: l.costSol, firstBuyOut: l.firstBuyOut }, sent: 0 }; store.prepare(plan); return ready(plan); };
    if (mint) {
      if (store.coins.has(mint) || (await this.o.watch.open(mint))) return { mint, open: true, transactions: [], costSol: '0', firstBuySol: '0', firstBuyOut: '0' };
      const plans = store.prepared(mint), p = plans[0]; if (!p) throw new ChainError('There is no such launch here.'); if (b.payer !== p.launcher) throw new ChainError('Only the wallet that started this launch can finish it.');
      // Anybody can ask this in the launcher's name. Without his ticket they get a plan of their own, which only he can sign, and learn nothing about his: whoever knows its addresses can stop it.
      const mine = plans.find(x => x.ticket === b.ticket), ticket = mine?.ticket ?? newTicket(); if (this.making.has(ticket)) throw new ChainError('This launch is being prepared right now.'); this.making.add(ticket);
      try {
        if (mine && (await connection.getBlockHeight('confirmed')) <= mine.last) return ready(mine); // still good, so the same ones again: two different tries could get in each other's way
        const route = p.ref.parent ? store.route(p.ref.parent).map(c => c.ref) : [];
        const l = await resumeLaunch(connection, { payer: p.launcher, keeper: p.ref.keeper, mint, parent: route.at(-1) ?? null, route, firstBuySol: p.first, ...p.card.chosen }).catch(x => { throw !/never made/.test(String(x?.message)) ? x : new ChainError(plans.some(y => y.sent === 2) ? 'The network is behind right now. Try again in a moment.' : 'The first try never started, so no coin was made. Press Launch to make a fresh one.'); });
        return keep(l, { ...p, ticket });
      } finally { this.making.delete(ticket); }
    }
    const center = store.center(), card = { ...this.cardOf(b), chosen: center ? choicesOf(b) : null }; if (!center && (!this.o.center || b.payer !== this.o.center)) throw new ChainError('Launching opens with $SNGL, and it isn’t there yet. Nothing was paid.');
    const parent = center ? store.route(this.coin(b.parent || center.mint).mint).map(c => c.ref) : [], first = b.firstBuySol === undefined || b.firstBuySol === '' ? '0' : String(b.firstBuySol); if (parent.length > 1) throw new ChainError(`Coins of people are paired with $${center!.ticker}. Only an AI can pair a new coin with its own.`);
    // when SOL is worth very much, a new coin could already be at the point where the AI takes over
    if (card.chosen && POINTS[card.chosen.point] && this.o.view.startUsd() * 1.5 > POINTS[card.chosen.point]) throw new ChainError('A new coin is already worth almost that much right now. Choose a later moment for the AI.');
    const meta = this.meta(card), coin = Keypair.generate(), keeper = center ? await this.o.door.address(coin.publicKey.toBase58()) : null;
    const l = await buildLaunch(connection, { payer: b.payer as string, keeper, mint: coin, name: card.name, ticker: card.ticker, uri: meta.uri, parent: parent.at(-1) ?? null, route: parent, firstBuySol: first, ...card.chosen }); meta.keep();
    return keep(l, { card: { ...card, meta: meta.name }, launcher: b.payer as string, first, ticket: newTicket() });
  }

  /** The public description of a coin, where wallets look for its picture. */
  private meta(card: Omit<Card, 'meta'>, name = `${randomBytes(8).toString('hex')}.json`) {
    const image = card.picture && `${this.o.url}/i/${card.picture}`, about = JSON.stringify({ name: card.name, symbol: card.ticker, description: card.about, ...(image && { image }), ...(card.site && { external_url: card.site }), ...(card.x && { twitter: `https://x.com/${card.x}` }) });
    return { name, uri: `${this.o.url}/m/${name}`, keep: () => this.write('m', name, about) };
  }

  // passing on
  private know(base64: string, kind: Kind, mint: string, last: number, position = '', index = 0) { const tx = VersionedTransaction.deserialize(Buffer.from(base64, 'base64')); this.built.set(hash(tx.message.serialize()), { kind, mint, position, index, until: Date.now() + 180_000, last, shape: shape(tx) }); }
  /** Only transactions that were prepared here. A wallet may add its own safety checks, and nothing else. A launch gets the signatures of its new accounts here, after the wallet's. */
  private check(base64: unknown) {
    let tx: VersionedTransaction, now: Shape; try { tx = VersionedTransaction.deserialize(Buffer.from(String(base64), 'base64')); now = shape(tx); } catch { throw new ChainError('That is not a transaction.'); }
    const known = this.built.get(hash(tx.message.serialize())) ?? [...this.built.values()].find(b => guarded(b.shape, now));
    if (!known || known.until < Date.now()) throw new ChainError('This took too long, or your wallet changed something. Try again.'); if (!signed(tx)) throw new ChainError('The wallet did not sign it.');
    if (known.kind === 'launch') cosign(tx, this.o.store.prepared(known.mint).find(p => p.ref.position === known.position)?.made.keys ?? []); return { raw: tx.serialize(), signature: bs58.encode(tx.signatures[0]), ...known };
  }
  private async pass(b: Record<string, unknown>) {
    if (!Array.isArray(b.transactions) || !b.transactions.length || b.transactions.length > 4) throw new ChainError('That is not a valid request.');
    let list: ReturnType<Http['check']>[]; try { list = b.transactions.map(t => this.check(t)); } catch (x) { const done = b.transactions.length === 1 && (await this.landed(b.transactions[0])); if (done) return done; throw x; } const { kind, mint } = list[0]; if (list.some(t => t.mint !== mint || t.kind !== kind || t.position !== list[0].position)) throw new ChainError('These transactions do not belong together.');
    // a launch starts with its first one. A later one alone costs its sender nothing, and we would look for that coin for a week
    if (list.some((t, i) => t.index !== i)) throw new ChainError('It has to be sent from its first transaction on.');
    // pressed twice, or a page that was opened again: a trade gets the same answer, a launch waits for the first try and then goes on
    const lock = `${kind} ${kind === 'launch' ? mint : list[0].signature}`, once = kind !== 'launch'; for (let w; (w = this.sending.get(lock)); ) { const r = await w.catch(x => { if (once) throw x; }); if (once) return r; }
    const run = this.carry(list); this.sending.set(lock, run); try { return await run; } finally { this.sending.delete(lock); }
  }
  /** A trade this server doesn't remember, because it started again in between. If the network has it, it worked, and nobody should be told to try again. */
  private async landed(base64: unknown) {
    let signature = ''; try { signature = bs58.encode(VersionedTransaction.deserialize(Buffer.from(String(base64), 'base64')).signatures[0]); } catch { return null; }
    const s = (await this.o.connection.getSignatureStatuses([signature], { searchTransactionHistory: true }).catch(() => null))?.value[0]; if (!s || s.err || s.confirmationStatus === 'processed') return null;
    await this.o.watch.signature(signature).catch(() => {}); const t = this.o.store.tradeOf(signature); return t ? { signature, sol: t.sol, tokens: t.tokens } : null;
  }
  private async carry(list: ReturnType<Http['check']>[]) {
    const { kind, mint, position } = list[0], { store, watch, connection: c } = this.o;
    if (kind === 'trade') { const { signature } = list[0], known = store.tradeOf(signature); if (known) return { signature, sol: known.sol, tokens: known.tokens }; await deliver(this.o.connection, list[0], 'Nothing was traded.'); await watch.signature(signature).catch(() => {}); watch.soon(); const t = store.tradeOf(signature); return { signature, ...(t && { sol: t.sol, tokens: t.tokens }) }; }
    const taken = () => store.sent(mint, position), last = list.at(-1)!, now = store.coins.get(mint); if (now) return { signature: last.signature, coin: this.o.view.card(now) }; const again = 'Press the button again to go on. The coin itself may be made already, and then all of it is in your wallet.';
    // one after the other: the table names the coin, and nobody may read that name before the coin is there
    for (const t of list.slice(0, -1)) { await deliver(this.o.connection, t, again, taken); store.made(mint); }
    if (list.length > 1) await slots(this.o.connection);
    // refused for good, for example because the price moved: the next press gets a new one instead of the same again
    await deliver(this.o.connection, last, `The pool is not open. ${again}`, taken).catch(x => { if (x.refused) store.stale(mint, position); throw x; }); store.made(mint); let coin: Coin | null = null; for (let i = 0; !coin && i < 20; i++) { coin = await watch.open(mint).catch(() => null); if (!coin) await nap(400); }
    return { signature: last.signature, coin: coin && this.o.view.card(coin) };
  }
}
