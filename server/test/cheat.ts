// People who cheat, and a network that fails: node test/cheat.ts   (about a minute, fake money only, own private copy of Solana)
import { mkdtempSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { AddressLookupTableInstruction, AddressLookupTableProgram, ComputeBudgetProgram, Connection, Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction, type TransactionInstruction } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { CLMM_LOCK_AUTH_ID, CLMM_LOCK_PROGRAM_ID, CLMM_PROGRAM_ID, ClmmInstrument, PoolInfoLayout, TickUtil, getPdaExBitmapAccount, getPdaLockClPositionIdV2, getPdaMetadataKey, getPdaPersonalPositionAddress, getPdaProtocolPositionAddress, getPdaTickArrayAddress } from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { start } from '../src/app/start.ts';
import { AMM_CONFIG } from '../src/chain/config.ts';
import { arrayStart, coinIsA, parentKey, poolAddresses } from '../src/chain/pool.ts';
import { arrived, isLive } from '../src/chain/read.ts';
import { ataOf, cosign, programOf } from '../src/chain/tx.ts';
import type { CoinRef } from '../src/chain/types.ts';
import { door } from './door.ts';
import { nap, startSurfnet, wallet } from './surfnet.ts';

let bad = 0; const t0 = Date.now(), ok = (name: string, v: unknown, more: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'BAD ', name, more, `${((Date.now() - t0) / 1000).toFixed(0)}s`); };
const net = await startSurfnet(), c = net.connection, dir = mkdtempSync(join(tmpdir(), 'singularity-cheat-')), port = 4900 + Math.floor(Math.random() * 80), url = `http://127.0.0.1:${port}`, maker = await wallet(c, 20), keeper = await door(c.rpcEndpoint, dir), app = await start({ keeper: keeper.url, rpc: c.rpcEndpoint, port, data: dir, pause: 700, practice: true, center: maker.publicKey.toBase58() });
type Any = any; // eslint-disable-line
const get = async (p: string): Promise<Any> => (await fetch(url + p)).json(), post = async (p: string, b: unknown): Promise<Any> => { const r = await fetch(url + p, { method: 'POST', body: b instanceof Uint8Array ? (b as never) : JSON.stringify(b) }); return { status: r.status, ...(await r.json() as object) }; };
const sign = (list: string[], k: Keypair) => list.map(b => { const tx = VersionedTransaction.deserialize(Buffer.from(b, 'base64')); tx.sign([k]); return Buffer.from(tx.serialize()).toString('base64'); });
const settled = async (signature: string) => { for (let i = 0; i < 60; i++) { const s = (await c.getSignatureStatuses([signature])).value[0]; if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') return s.err ? JSON.stringify(s.err) : null; await nap(200); } return 'never seen'; };
const push = async (base64: string) => { try { return await settled(await c.sendRawTransaction(Buffer.from(base64, 'base64'), { skipPreflight: true })); } catch (x) { return String((x as Error).message).slice(0, 300); } };
const own = async (k: Keypair, instructions: TransactionInstruction[], helpers: Keypair[] = []) => { const { blockhash } = await c.getLatestBlockhash('confirmed'), tx = new VersionedTransaction(new TransactionMessage({ payerKey: k.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message()); tx.sign([k, ...helpers]); return push(Buffer.from(tx.serialize()).toString('base64')); };
const steps = async (base64: string) => { const { message } = VersionedTransaction.deserialize(Buffer.from(base64, 'base64')), addressLookupTableAccounts = await Promise.all(message.addressTableLookups.map(async x => (await c.getAddressLookupTable(x.accountKey)).value!)); return TransactionMessage.decompile(message, { addressLookupTableAccounts }).instructions; }, waitSlots = async () => { const s = await c.getSlot('confirmed'); while ((await c.getSlot('confirmed')) < s + 2) await nap(150); };
/** what a cheater would have if he got hold of the keys of the new accounts too */
const all = (l: Any, k: Keypair) => sign(l.transactions, k).map(b => Buffer.from(cosign(VersionedTransaction.deserialize(Buffer.from(b, 'base64')), app.store.prepared(l.mint)[0].made.keys).serialize()).toString('base64'));
const plan = (mint: string) => app.store.prepared(mint)[0].ref, listed = async (mint: string) => (await get('/state')).coins.some((x: Any) => x.mint === mint), who = (k: Keypair) => k.publicKey.toBase58();

try {
  const [crook, ann, bob] = [await wallet(c, 60), await wallet(c, 60), await wallet(c, 60)];
  const prepare = (k: Keypair, name: string, parent: string | undefined, more = {}) => post('/launch', { payer: who(k), name, ticker: name.toUpperCase().slice(0, 10), parent, ...more }), launch = async (k: Keypair, name: string, parent?: string, more = {}) => { const l = await prepare(k, name, parent, more); return l.error ? l : { ...l, ...(await post('/send', { transactions: sign(l.transactions, k) })) }; };
  const trade = (k: Keypair, coin: string, side: string, amount: string, more = {}) => post('/trade', { payer: who(k), coin, side, amount, ...more });

  // ---------------------------------------------------------------- the center
  const early = await launch(crook, 'Fake'); ok('a stranger cannot open the center', /Launching opens with/.test(early.error), early.error);
  let l1 = await prepare(maker, 'Middle', undefined); while (!l1.error && Math.abs(new PublicKey(l1.mint).toBytes()[0] - 128) > 64) l1 = await prepare(maker, 'Middle', undefined); // not at the edge of all addresses, or almost no coin lands on the other side of it
  const l2 = await prepare(maker, 'Second', undefined), first = await post('/send', { transactions: sign(l1.transactions, maker) }), second = await post('/send', { transactions: sign(l2.transactions, maker) }), C = l1.mint; ok('even its own wallet gets only one', first.coin?.parent === null && !second.coin && !(await listed(l2.mint)), first.error ?? '');
  const ember = await launch(ann, 'Ember', C, { firstBuySol: '1' }), E = ember.mint; ok('a normal launch still works', ember.coin?.parent === C, ember.error);

  // ---------------------------------------------------------------- a launch with a table the launcher can still change
  { const l = await prepare(crook, 'Openback', C), ref = plan(l.mint), [a, , z] = all(l, crook), coin = await push(a), ix = (await steps(l.transactions[1])).filter(x => !x.programId.equals(ComputeBudgetProgram.programId));
    ok('he makes the table himself and does not freeze it', !(await own(crook, ix.filter(x => !(x.programId.equals(AddressLookupTableProgram.programId) && x.data[0] === 1))))); await waitSlots(); const pool = await push(z); app.store.sent(l.mint, ref.position); await nap(7000);
    ok('coin and pool open, but it is not listed', !coin && !pool && (await arrived(c, [ref]))[0] && !(await isLive(c, ref)) && !(await listed(l.mint)), coin ?? pool ?? ''); ok('and nobody can buy it here', (await trade(ann, l.mint, 'buy', '1000000000')).status === 404); }

  // ---------------------------------------------------------------- the whole supply stays with him: his table points to another coin
  { const l = await prepare(crook, 'Rug', C), ref = plan(l.mint), side = (r: CoinRef) => coinIsA(new PublicKey(r.mint), parentKey(r)); let d = await prepare(crook, 'Decoy', C); while (side(plan(d.mint)) !== side(ref)) d = await prepare(crook, 'Decoy', C);
    const list = async (b: string) => { const ix = (await steps(b)).filter(x => x.programId.equals(AddressLookupTableProgram.programId)); return { create: ix[0], opens: (await steps(b)).filter(x => ![AddressLookupTableProgram, ComputeBudgetProgram].some(p => x.programId.equals(p.programId))), keys: AddressLookupTableInstruction.decodeExtendLookupTable(ix[1]).addresses }; }, mine = await list(l.transactions[1]), other = await list(d.transactions[1]), nft = new PublicKey(ref.position), feeKey = new PublicKey(ref.feeKey);
    const his = new Set([ref.keeper!, getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, nft).publicKey, getAssociatedTokenAddressSync(nft, crook.publicKey, true, TOKEN_2022_PROGRAM_ID), getAssociatedTokenAddressSync(nft, CLMM_LOCK_AUTH_ID, true, TOKEN_2022_PROGRAM_ID), getPdaLockClPositionIdV2(CLMM_LOCK_PROGRAM_ID, feeKey).publicKey, getAssociatedTokenAddressSync(feeKey, new PublicKey(ref.keeper!), true), getPdaMetadataKey(feeKey).publicKey].map(String));
    const table = new PublicKey(ref.table!), mixed = mine.keys.map((k, i) => (his.has(k.toBase58()) ? k : other.keys[i])), tableOk = await own(crook, [mine.create, AddressLookupTableProgram.extendLookupTable({ lookupTable: table, authority: crook.publicKey, payer: crook.publicKey, addresses: mixed.slice(0, 25) })]); await own(crook, mine.opens); if (mixed.length > 25) await own(crook, [AddressLookupTableProgram.extendLookupTable({ lookupTable: table, authority: crook.publicKey, payer: crook.publicKey, addresses: mixed.slice(25) })]); await own(crook, [AddressLookupTableProgram.freezeLookupTable({ lookupTable: table, authority: crook.publicKey })]);
    const a = await push(all(l, crook)[0]), b = await push(all(d, crook)[0]); await waitSlots(); const z = await push(all(l, crook)[2]), here = (await arrived(c, [ref]))[0]; ok('the trick itself works on the chain: the position lands in the other pool', !tableOk && !a && !b && !z && here, z ?? '');
    app.store.sent(l.mint, ref.position); await nap(7000);
    ok('the coin has a pool, but nothing is in it, so it is not listed', !(await isLive(c, ref)) && !(await listed(l.mint))); }

  // ---------------------------------------------------------------- a robot attacks a launch halfway
  { const t = await trade(crook, C, 'buy', '2000000000'); await post('/send', { transactions: sign([t.transaction], crook) }); }
  const attacked = async () => { const l = await prepare(bob, 'Attacked', C, { firstBuySol: '1' }); if (l.error) throw new Error(`No launch: ${l.error}`); return l; };
  for (const side of ['A', 'B']) { let l = await attacked(); while (coinIsA(new PublicKey(l.mint), new PublicKey(C)) !== (side === 'A')) l = await attacked(); const ref = plan(l.mint), signed = all(l, bob), coin = new PublicKey(ref.mint), middle = new PublicKey(C), at = poolAddresses(coin, middle, ref), isA = coinIsA(coin, middle), me = crook.publicKey;
    ok(`side ${side}: before the coin is there its pool cannot be opened`, await own(crook, [openPool(me, at, 0)]));
    const first = await push(signed[0]), pool = async () => PoolInfoLayout.decode((await c.getAccountInfo(at.pool, 'confirmed'))!.data), start = (await pool()).sqrtPriceX64.toString(); ok('coin and pool are born together', !first, first ?? '');
    ok('so afterwards it cannot be opened at another price', await own(crook, [openPool(me, at, 0)]));
    const begin = isA ? ref.tickLower : ref.tickUpper, open = createAssociatedTokenAccountIdempotentInstruction(me, ataOf(coin, me), me, coin, TOKEN_2022_PROGRAM_ID), array = (tick: number) => getPdaTickArrayAddress(CLMM_PROGRAM_ID, at.pool, arrayStart(tick)).publicKey;
    /** puts something into the pool on one side of its price: only the middle coin on his side, only the new coin on the other */
    const put = (low: number, high: number, a: string, b: string, byA: boolean) => { const nft = Keypair.generate(); return own(crook, [open, ClmmInstrument.openPositionWithToken22NftInstruction(CLMM_PROGRAM_ID, me, at.pool, me, nft.publicKey, getAssociatedTokenAddressSync(nft.publicKey, me, true, TOKEN_2022_PROGRAM_ID), getPdaProtocolPositionAddress(CLMM_PROGRAM_ID, at.pool, low, high).publicKey,
      array(low), array(high), getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, nft.publicKey).publicKey, ataOf(at.mintA, me), ataOf(at.mintB, me), at.vaultA, at.vaultB, at.mintA, at.mintB, low, high, arrayStart(low), arrayStart(high), new BN(0), new BN(a), new BN(b), false, byA)], [nft]); };
    const swap = (buy: boolean, tick: number) => own(crook, [open, ClmmInstrument.swapV2Instruction(CLMM_PROGRAM_ID, me, at.pool, AMM_CONFIG, ataOf(buy ? middle : coin, me), ataOf(buy ? coin : middle, me), buy ? at.vaultParent : at.vaultCoin, buy ? at.vaultCoin : at.vaultParent, buy ? middle : coin, buy ? coin : middle, [array(tick), array(begin)], at.observation, new BN(1_000_000), new BN(0), new BN(0), true)]);
    ok('he can put his own middle coins below the price', !(await (isA ? put(begin - 2400, begin - 120, '0', '1000000000', false) : put(begin + 120, begin + 2400, '1000000000', '0', true))));
    ok('but not one new coin, because he has none', await (isA ? put(begin + 120, begin + 2400, '1', '0', true) : put(begin - 2400, begin - 120, '0', '1', false)));
    ok('and he cannot buy or sell in the empty pool', (await swap(true, isA ? begin + 7200 : begin - 7200)) && (await swap(false, isA ? begin - 2400 : begin + 2400)));
    ok('the price has not moved at all', (await pool()).sqrtPriceX64.toString() === start);
    await push(signed[1]); const table = (await steps(l.transactions[1])).find(x => x.programId.equals(AddressLookupTableProgram.programId) && x.data[0] === 2)!, seen = AddressLookupTableInstruction.decodeExtendLookupTable(table).addresses, none = (await c.getMultipleAccountsInfo(seen, 'confirmed')).flatMap((x, i) => (x ? [] : [seen[i]]));
    ok('he sends dust to every address the launch still needs', none.length > 3 && !(await own(crook, none.map(k => SystemProgram.transfer({ fromPubkey: me, toPubkey: k, lamports: 900_000 })))), `${none.length} addresses`);
    const r = await post('/send', { transactions: sign(l.transactions, bob) }), mine = await get(`/wallet/${who(bob)}`); ok('and the launch still opens, with exactly the first buy that was promised', r.coin?.mint === l.mint && BigInt(mine.coins[l.mint]) - BigInt(l.firstBuyOut) < 1000n && BigInt(mine.coins[l.mint]) >= BigInt(l.firstBuyOut), r.error ?? `${mine.coins[l.mint]} of ${l.firstBuyOut}`); ok('at the usual start price', r.coin?.cap > 39 && r.coin?.cap < 46, r.coin?.cap); }

  // ---------------------------------------------------------------- the price of the middle coin runs away while he signs
  { const l = await prepare(bob, 'Runaway', C, { firstBuySol: '1' }), signed = sign(l.transactions, bob), t = await trade(crook, C, 'buy', '9000000000'); await post('/send', { transactions: sign([t.transaction], crook) }); const r = await post('/send', { transactions: signed }); ok('he hears why, and nothing of the first buy is spent', /price moved too much.*not open/.test(r.error) && r.moved === true, r.error);
    const again = await post(`/launch/${l.mint}`, { payer: who(bob) }), done = await post('/send', { transactions: sign(again.transactions ?? [], bob) }); ok('and the next press works with the new price', again.transactions?.length === 2 && done.coin?.mint === l.mint, again.error ?? done.error); }

  // ---------------------------------------------------------------- prices
  { const q = await post('/quote', { coin: E, side: 'buy', amount: '1000000000' }), t = await trade(ann, E, 'buy', '1000000000', { atLeast: q.minOut }); ok('a buy promises what the page showed', t.minOut === q.minOut, t.error); const w = await trade(ann, E, 'buy', '1000000000', { atLeast: String(BigInt(q.out) + 1n) }); ok('and is stopped when the price is worse by now', /price just moved/.test(w.error), w.error); }
  { const real = Connection.prototype.getSignaturesForAddress; let asked = 0; await nap(2500); Connection.prototype.getSignaturesForAddress = function (...a) { asked++; return real.apply(this, a); }; const t = await trade(ann, C, 'buy', '1000000'); await post('/send', { transactions: sign([t.transaction], ann) }); await nap(3000); Connection.prototype.getSignaturesForAddress = real; ok('a tiny buy of the center makes the server look only at the pool that was traded in', asked === 1, `${asked} of ${app.store.coins.size} pools`); }
  { const pools = new Set(app.store.refs().map(r => r.pool)); for (const m of [C, E]) { const h = (await get(`/coin/${m}`)).holders; ok('no pool is shown as a holder', h.length && !h.some((x: Any) => pools.has(x.owner))); } const x = await get(`/coin/${E}`); ok('the first buy counts for the new coin', x.trades.at(-1)?.sol === '1000000000' && x.trades.at(-1)?.side === 'buy'); }

  // ---------------------------------------------------------------- a network that fails at the worst moment
  { const p = Connection.prototype, status = p.getSignatureStatuses, sending = p.sendRawTransaction; let n = 0, m = 0; p.getSignatureStatuses = function (...a) { return n++ < 3 ? Promise.reject(new Error('503')) : status.apply(this, a); }; p.sendRawTransaction = async function (...a) { const s = await sending.apply(this, a); if (m++ === 0) throw new Error('timeout'); return s; };
    const before = app.store.count(E), t = await trade(ann, E, 'buy', '500000000'), r = await post('/send', { transactions: sign([t.transaction], ann) }); p.getSignatureStatuses = status; p.sendRawTransaction = sending; ok('a trade that went through is never called failed', r.signature && r.sol === '500000000' && BigInt(r.tokens) > 0n && app.store.count(E) === before + 1, r.error ?? ''); }

  // ---------------------------------------------------------------- the server itself
  const raw = (text: string) => new Promise<string>(done => { const s = connect(port, '127.0.0.1', () => s.write(text)); let all = ''; s.on('data', d => { all += d; }); s.on('close', () => done(all.split('\r\n')[0])); s.on('error', () => done('closed')); setTimeout(() => s.destroy(), 700); }), odd = await Promise.all(['//', '/\\', '/%zz', 'http://[', '*', '/i/%2e%2e/x.png', '/stream?u=%00'].map(p => raw(`GET ${p} HTTP/1.1\r\nHost: x\r\n\r\n`))); ok('strange addresses do not stop it', (await get('/state')).coins.length > 1, odd.map(x => x.split(' ')[1]).join(' '));
  const huge = Buffer.alloc(100); Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(huge); huge.writeUInt32BE(30_000, 16); huge.writeUInt32BE(30_000, 20); ok('a tiny file with a giant picture is refused', /1024/.test((await post('/picture', huge)).error));
  for (const name of ['Em\u200bber', 'rebmE\u202e', '\u3164']) ok('invisible letters in a name are refused', (await prepare(ann, name, C)).error);
  const nobody = await get(`/wallet/${who(Keypair.generate())}`); ok('an unknown wallet is just empty', nobody.sol === '0' && !Object.keys(nobody.coins).length);
} catch (x) { ok('stopped', false, x); } finally { await app.stop().catch(() => {}); await keeper.stop(); await net.stop(); rmSync(dir, { recursive: true, force: true }); }
console.log(bad ? `${bad} broken` : 'everything works'); process.exit(bad ? 1 : 0);

function openPool(payer: PublicKey, at: ReturnType<typeof poolAddresses>, tick: number) {
  return ClmmInstrument.createPoolInstruction(CLMM_PROGRAM_ID, at.pool, payer, AMM_CONFIG, at.observation, at.mintA, at.vaultA, programOf(at.mintA), at.mintB, at.vaultB, programOf(at.mintB), getPdaExBitmapAccount(CLMM_PROGRAM_ID, at.pool).publicKey, TickUtil.getSqrtPriceAtTick(tick), undefined);
}
