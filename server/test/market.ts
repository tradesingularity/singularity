// A whole market for one test: our server on its own private copy of Solana, with fake money and some wallets.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Keypair, PublicKey, TransactionMessage, VersionedTransaction, type TransactionInstruction } from '@solana/web3.js';
import { start } from '../src/app/start.ts';
import { cosign } from '../src/chain/tx.ts';
import type { Launch } from '../src/chain/launch.ts';
import { DEFAULTS } from '../src/chain/rules.ts';
import { travel } from './clock.ts';
import { put } from './coins.ts';
import { door } from './door.ts';
import type { KeeperSettings } from '../src/keeper/start.ts';
import { signText } from '../src/chain/entry.ts';
import { nap, startSurfnet, wallet } from './surfnet.ts';

export type Any = any; // eslint-disable-line
export const who = (k: Keypair) => k.publicKey.toBase58(), read = (b: string) => VersionedTransaction.deserialize(Buffer.from(b, 'base64')), write = (tx: VersionedTransaction) => Buffer.from(tx.serialize()).toString('base64');
export const sign = (list: string[], k: Keypair) => list.map(b => { const tx = read(b); tx.sign([k]); return write(tx); });

/** more: what the keeper does. Without it, it only tells addresses. */
export async function market(name: string, more?: (rpc: string) => Partial<KeeperSettings> | Promise<Partial<KeeperSettings>>) {
  let bad = 0; const t0 = Date.now(), ok = (what: string, v: unknown, more: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'BAD ', what, more, `${((Date.now() - t0) / 1000).toFixed(0)}s`); };
  const net = await startSurfnet(), c = net.connection, dir = mkdtempSync(join(tmpdir(), `singularity-${name}-`)), port = 4900 + Math.floor(Math.random() * 80), url = `http://127.0.0.1:${port}`, maker = await wallet(c, 100), wants = { market: url, leap: true, pause: 700, idle: !more, ...(await more?.(c.rpcEndpoint)) }, settings = (k: string) => ({ keeper: k, rpc: c.rpcEndpoint, port, data: dir, pause: 700, practice: true, center: who(maker), skip: (s: number) => travel(c, s) });
  let keeper = await door(c.rpcEndpoint, dir, wants), app = await start(settings(keeper.url));
  const get = async (p: string): Promise<Any> => (await fetch(url + p)).json(), post = async (p: string, b: unknown): Promise<Any> => { const r = await fetch(url + p, { method: 'POST', body: b instanceof Uint8Array ? (b as never) : JSON.stringify(b) }); return { status: r.status, ...(await r.json() as object) }; };
  const card = async (mint: string): Promise<Any> => (await get('/state')).coins.find((x: Any) => x.mint === mint), until = async (what: string, done: () => unknown | Promise<unknown>, seconds = 40) => { for (let i = 0; i < seconds * 2; i++) { if (await done()) return true; await nap(500); } console.log(`     waited ${seconds} s for: ${what}`); return false; }, skip = (seconds: number) => post('/skip', { seconds });
  /** signs a text the way the page does, and sends it with everything it says */
  const signs = (path: string, k: Keypair, text: string, body: object) => post(path, { ...body, signature: signText(k, text) });
  const settled = async (signature: string) => { for (let i = 0; i < 80; i++) { const s = (await c.getSignatureStatuses([signature])).value[0]; if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return s.err ? JSON.stringify(s.err) : null; await nap(150); } return 'never seen'; };
  /** past our server, straight to the network. null when it worked */
  const push = async (base64: string) => { try { return await settled(await c.sendRawTransaction(Buffer.from(base64, 'base64'), { skipPreflight: true })); } catch (x) { return String((x as Error).message).slice(0, 300); } };
  const own = async (k: Keypair, instructions: TransactionInstruction[], helpers: Keypair[] = []) => { const { blockhash } = await c.getLatestBlockhash('confirmed'), tx = new VersionedTransaction(new TransactionMessage({ payerKey: k.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message()); tx.sign([k, ...helpers]); return push(write(tx)); };
  const prepare = (k: Keypair, name: string, parent?: string, more = {}) => post('/launch', { payer: who(k), name, ticker: name.toUpperCase().slice(0, 10), parent, ...more });
  const launch = async (k: Keypair, name: string, parent?: string, more = {}) => { const l = await prepare(k, name, parent, more); return l.error ? l : { ...l, ...(await post('/send', { transactions: sign(l.transactions, k) })) }; };
  const build = (k: Keypair, coin: string, side: string, amount: string, more = {}) => post('/trade', { payer: who(k), coin, side, amount, ...more }), trade = async (k: Keypair, coin: string, side: string, amount: string) => { const t = await build(k, coin, side, amount); return t.error ? t : { ...t, ...(await post('/send', { transactions: sign([t.transaction], k) })) }; };
  /** signed by everybody, the server's hidden keys too */
  const all = (l: Any, k: Keypair) => sign(l.transactions, k).map(b => write(cosign(read(b), app.store.prepared(l.mint)[0].made.keys)));
  const plan = (mint: string) => app.store.prepared(mint)[0].ref, listed = async (mint: string) => (await get('/state')).coins.some((x: Any) => x.mint === mint), slots = async () => { const s = await c.getSlot('confirmed'); while ((await c.getSlot('confirmed')) < s + 2) await nap(100); };
  /** a coin paired with any other one, straight on the chain, the way only an AI may do it. Our server lists it like everybody else's */
  const nest = async (k: Keypair, name: string, parent: string, first = '0'): Promise<{ mint: string; signature: string; launch: Launch }> => {
    const mint = Keypair.generate(), id = who(mint), { ref, launch, receipts } = await put(c, k, name, app.store.route(parent).map(x => x.ref), new PublicKey(await keeper.keeper.address(id)), { ...DEFAULTS, first, mint });
    app.store.prepare({ card: { name, ticker: name.toUpperCase(), about: '', picture: '', x: '', site: '', meta: '', chosen: DEFAULTS }, ref, launcher: who(k), first, last: 0, made: launch, sent: 1, ticket: name }); for (let i = 0; i < 20 && !app.store.coins.has(id); i++) { await app.watch.open(id); await nap(200); } return { mint: id, signature: receipts.at(-1)!.signature, launch };
  };
  const held = async (k: Keypair, mint: string) => BigInt((await get(`/wallet/${who(k)}?with=${mint}`)).coins[mint] ?? 0), end = async () => { await app.stop().catch(() => {}); await keeper.stop(); await net.stop(); rmSync(dir, { recursive: true, force: true }); console.log(bad ? `${bad} broken` : 'everything works'); process.exit(bad ? 1 : 0); };
  /** another keeper or market server in place of the old one. The keeper keeps nothing but its secret, the market its data */
  const again = { keeper: async (o: Partial<KeeperSettings> = {}) => { await keeper.stop(); keeper = await door(c.rpcEndpoint, dir, { ...wants, ...o, port: Number(new URL(keeper.url).port) }); }, stopKeeper: () => keeper.stop(), stopApp: () => app.stop(), app: async () => { app = await start(settings(keeper.url)); } };
  return { get app() { return app; }, get keeper() { return keeper.keeper; }, net, url, card, until, skip, signs, again, ok, c, maker, get, post, push, own, prepare, launch, build, trade, all, plan, listed, slots, nest, held, end, wallet: (sol: number) => wallet(c, sol) };
}
