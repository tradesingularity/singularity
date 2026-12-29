// Somebody meddles with a launch between its three transactions: node test/half.ts   (about a minute, fake money only, own private copy of Solana)
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AddressLookupTableProgram, AddressLookupTableInstruction, Connection, Keypair, PublicKey, TransactionMessage, VersionedTransaction, type TransactionInstruction } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, createTransferCheckedInstruction } from '@solana/spl-token';
import { start } from '../src/app/start.ts';
import { ataOf, cosign } from '../src/chain/tx.ts';
import { door } from './door.ts';
import { nap, startSurfnet, wallet } from './surfnet.ts';

let bad = 0; const t0 = Date.now(), ok = (name: string, v: unknown, more: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'BAD ', name, more, `${((Date.now() - t0) / 1000).toFixed(0)}s`); };
const net = await startSurfnet(), c = net.connection, dir = mkdtempSync(join(tmpdir(), 'singularity-half-')), port = 4990 + Math.floor(Math.random() * 80), url = `http://127.0.0.1:${port}`, maker = await wallet(c, 20), keeper = await door(c.rpcEndpoint, dir), app = await start({ keeper: keeper.url, rpc: c.rpcEndpoint, port, data: dir, pause: 700, practice: true, center: maker.publicKey.toBase58() });
type Any = any; // eslint-disable-line
const get = async (p: string): Promise<Any> => (await fetch(url + p)).json(), post = async (p: string, b: unknown): Promise<Any> => { const r = await fetch(url + p, { method: 'POST', body: JSON.stringify(b) }); return { status: r.status, ...(await r.json() as object) }; };
const read = (b: string) => VersionedTransaction.deserialize(Buffer.from(b, 'base64')), write = (tx: VersionedTransaction) => Buffer.from(tx.serialize()).toString('base64'), who = (k: Keypair) => k.publicKey.toBase58();
const sign = (list: string[], k: Keypair) => list.map(b => { const tx = read(b); tx.sign([k]); return write(tx); });
const push = async (b: string) => { const s = await c.sendRawTransaction(Buffer.from(b, 'base64'), { skipPreflight: true }); for (let i = 0; i < 60; i++) { const x = (await c.getSignatureStatuses([s])).value[0]; if (x?.confirmationStatus === 'confirmed' || x?.confirmationStatus === 'finalized') return x.err ? JSON.stringify(x.err) : null; await nap(200); } return 'never seen'; };
const own = async (k: Keypair, instructions: TransactionInstruction[]) => { const { blockhash } = await c.getLatestBlockhash('confirmed'), tx = new VersionedTransaction(new TransactionMessage({ payerKey: k.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message()); tx.sign([k]); return push(write(tx)); };
const halves = async (k: Keypair): Promise<string[]> => (await get(`/wallet/${who(k)}`)).halves.map((h: Any) => h.mint);

try {
  const [crook, bob] = [await wallet(c, 90), await wallet(c, 60)];
  const prepare = (k: Keypair, name: string, parent?: string, more = {}) => post('/launch', { payer: who(k), name, ticker: name.toUpperCase(), parent, ...more }), trade = async (k: Keypair, coin: string, side: string, amount: string) => { const t = await post('/trade', { payer: who(k), coin, side, amount }); return t.error ? t : post('/send', { transactions: sign([t.transaction], k) }); };
  const middle = await prepare(maker, 'Middle'), C = middle.mint; ok('the center opens', (await post('/send', { transactions: sign(middle.transactions, maker) })).coin); await trade(crook, C, 'buy', '2000000000');
  /** the first two of three go through, then the line breaks */
  const break2 = async (name: string) => { const l = await prepare(bob, name, C, { firstBuySol: '1' }), { ref, made } = app.store.prepared(l.mint)[0]; app.store.sent(l.mint, ref.position); const early = await halves(bob); for (const b of sign(l.transactions.slice(0, 2), bob)) { const tx = read(b); cosign(tx, made.keys); const e = await push(write(tx)); if (e) throw new Error(e); } return { l, early }; };

  // ---------------------------------------------------------------- what a stranger can find out
  const { l, early } = await break2('Secret'); ok('nobody can look up the coin before it is on the chain', !early.length);
  for (let i = 0; i < 40 && !(await halves(bob)).length; i++) await nap(300); ok('afterwards its launcher sees that it is not finished', (await halves(bob)).join() === l.mint);
  const last = read(l.transactions[2]).message, keys = last.staticAccountKeys, there = await c.getMultipleAccountsInfo(keys, 'confirmed'), hidden = keys.filter((_, i) => !there[i]).map(String);
  const strangers = [await post(`/launch/${l.mint}`, { payer: who(bob) }), await post(`/launch/${l.mint}`, { payer: who(bob), ticket: 'x' }), await post(`/launch/${l.mint}`, { payer: who(bob), ticket: null })];
  const seen = new Set(strangers.flatMap(s => s.transactions.flatMap((b: string) => read(b).message.staticAccountKeys.map(String)))); for (const s of strangers) for (const ix of TransactionMessage.decompile(read(s.transactions[0]).message, { addressLookupTableAccounts: await Promise.all(read(s.transactions[0]).message.addressTableLookups.map(async x => (await c.getAddressLookupTable(x.accountKey)).value!)) }).instructions) if (ix.programId.equals(AddressLookupTableProgram.programId) && ix.data[0] === 2) AddressLookupTableInstruction.decodeExtendLookupTable(ix).addresses.forEach(k => seen.add(String(k)));
  ok('a stranger who asks in his name gets another plan, with none of his hidden addresses', hidden.length >= 5 && !hidden.some(k => seen.has(k)) && strangers.every(s => s.ticket !== l.ticket), `${hidden.length} hidden`);
  ok('and no answer has the keys of the new accounts', !JSON.stringify([l, strangers]).includes('keys')); ok('somebody else cannot finish it', /Only the wallet/.test((await post(`/launch/${l.mint}`, { payer: who(crook) })).error));
  const same = await post(`/launch/${l.mint}`, { payer: who(bob), ticket: l.ticket }); ok('he himself still gets the very same one', JSON.stringify(same.transactions) === JSON.stringify(l.transactions), same.error);

  // ---------------------------------------------------------------- made-up signatures
  { const t = Date.now(), forged = l.transactions.map((b: string) => { const tx = read(b); tx.signatures[0] = new Uint8Array(64).fill(7); return write(tx); }), wrong = l.transactions.map((b: string) => { const tx = read(b), as = read(sign([strangers[0].transactions[0]], bob)[0]); tx.signatures[0] = as.signatures[0]; return write(tx); });
    const r = [await post('/send', { transactions: forged }), await post('/send', { transactions: wrong })]; ok('a made-up signature is refused right away, so nobody can hold up his launch', r.every(x => /did not sign/.test(x.error)) && Date.now() - t < 2000, `${Date.now() - t} ms`); }

  // ---------------------------------------------------------------- one unit of the middle coin, sent to him in between
  { const to = ataOf(new PublicKey(C), bob.publicKey); ok('a robot sends him one unit of the middle coin', !(await own(crook, [createTransferCheckedInstruction(ataOf(new PublicKey(C), crook.publicKey), new PublicKey(C), to, crook.publicKey, 1n, 6, [], TOKEN_2022_PROGRAM_ID)])));
    const r = await post('/send', { transactions: sign(l.transactions, bob) }), mine = await get(`/wallet/${who(bob)}`); ok('the launch opens all the same, with its first buy', r.coin?.mint === l.mint && BigInt(mine.coins[l.mint]) >= BigInt(l.firstBuyOut), r.error); ok('and nothing is left open', !(await halves(bob)).length); }

  // ---------------------------------------------------------------- nothing paid for is ever forgotten
  { const { l: k } = await break2('Patience'), finish = () => post(`/launch/${k.mint}`, { payer: who(bob), ticket: k.ticket }); for (let i = 0; i < 40 && !(await halves(bob)).length; i++) await nap(300); app.store.db.prepare('UPDATE launches SET last = 0 WHERE mint = ?').run(k.mint);
    const p = Connection.prototype, real = p.getMultipleAccountsInfo; p.getMultipleAccountsInfo = async (keys: PublicKey[]) => keys.map(() => null); const behind = await finish(); p.getMultipleAccountsInfo = real; ok('an answer from a computer that is behind does not end it', /behind right now/.test(behind.error) && (await halves(bob)).join() === k.mint, behind.error);
    const had = BigInt((await get(`/wallet/${who(crook)}`)).coins[C]), up = await trade(crook, C, 'buy', '30000000000'), far = await finish(); ok('when the middle coin is worth far more, it waits', !up.error && /far more or far less/.test(far.error) && (await halves(bob)).join() === k.mint, up.error ?? far.error);
    const now = BigInt((await get(`/wallet/${who(crook)}`)).coins[C]), down = await trade(crook, C, 'sell', String(now - had)), again = await finish(), r = again.error ? again : await post('/send', { transactions: sign(again.transactions, bob) }); ok('and when the price is back it can be finished', !down.error && r.coin?.mint === k.mint, down.error ?? r.error); ok('the page is told what the first buy is and what it gets', again.firstBuySol === '1' && BigInt(again.firstBuyOut) > 0n); }
} catch (x) { ok('stopped', false, x); } finally { await app.stop().catch(() => {}); await keeper.stop(); await net.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(bad ? `${bad} broken` : 'everything works'); process.exit(bad ? 1 : 0);
