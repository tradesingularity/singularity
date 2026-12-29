// The whole life of a few coins on a private copy of Solana: throwaway wallets, fake SOL. Run: npm run test:chain
import assert from 'node:assert/strict';
import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import type { AddressLookupTableAccount, TransactionInstruction } from '@solana/web3.js';
import { AccountLayout, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getMint, getTokenMetadata, createSyncNativeInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import {
  CLMM_LOCK_AUTH_ID, CLMM_LOCK_PROGRAM_ID, CLMM_PROGRAM_ID, ClmmInstrument, LockClPositionLayoutV2, PersonalPositionLayout, PoolInfoLayout,
  getPdaLockClPositionIdV2, getPdaPersonalPositionAddress, getPdaProtocolPositionAddress, getPdaTickArrayAddress,
} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { START_CAP_SOL, SUPPLY } from '../src/chain/config.ts';
import { buildLaunch, resumeLaunch } from '../src/chain/launch.ts';
import type { Launch } from '../src/chain/launch.ts';
import { arrayStart, coinIsA, loadRoute, parentKey, poolAddresses } from '../src/chain/pool.ts';
import { isLive, parseTrade, readPrices } from '../src/chain/read.ts';
import { buildTrade } from '../src/chain/trade.ts';
import { launcherOf, payoutSteps, pendingFees, readPurse, tillOf } from '../src/chain/fees.ts';
import { TABLE } from '../src/chain/rules.ts';
import { cosign, programOf } from '../src/chain/tx.ts';
import type { CoinRef, Side } from '../src/chain/types.ts';
import { nap, patiently, send, startSurfnet, wallet } from './surfnet.ts';
import type { Receipt } from './surfnet.ts';

const began = Date.now(), net = await startSurfnet(), c = net.connection;
process.once('SIGINT', () => void net.stop().then(() => process.exit(130)));
console.log(`surfpool ${net.pid} on ${c.rpcEndpoint}`);
const table: Record<string, string | number>[] = [];
const ok = (what: string) => console.log(`ok   ${what}`);
const sol = (lamports: number | bigint) => (Number(lamports) / 1e9).toFixed(5);

const ata = (mint: string | PublicKey, owner: Keypair, program = programOf(new PublicKey(mint))) => getAssociatedTokenAddressSync(new PublicKey(mint), owner.publicKey, false, program);
const openAta = (mint: string | PublicKey, owner: Keypair) => createAssociatedTokenAccountIdempotentInstruction(owner.publicKey, ata(mint, owner), owner.publicKey, new PublicKey(mint), programOf(new PublicKey(mint)));
const held = async (mint: string, owner: Keypair) => { const info = await c.getAccountInfo(ata(mint, owner)); return info ? AccountLayout.decode(info.data).amount : null; };
const lamports = async (owner: Keypair) => BigInt(await c.getBalance(owner.publicKey));
const price = async (coins: CoinRef[]) => { const all = await patiently(() => readPrices(c, coins)); return coins.map(coin => all.get(coin.mint)!); };
const both = (launch: Launch, tx: string) => Buffer.from(cosign(VersionedTransaction.deserialize(Buffer.from(tx, 'base64')), launch.keys).serialize()).toString('base64');
/** stands for the sealed wallet of every coin in here */
const sealed = Keypair.generate();
const address = () => Keypair.generate().publicKey.toBase58();
const near = (a: number, b: number, share: number, what: string) => assert.ok(Math.abs(a / b - 1) <= share, `${what}: ${a} is not close to ${b}`);
const note = (what: string, r: Receipt) => { table.push({ what, bytes: r.bytes, 'compute units': r.units }); };

/** A mint on the wanted side of the pool. */
function mintOn(side: 'A' | 'B', parent: CoinRef | null): Keypair {
  for (;;) { const pair = Keypair.generate(); if (coinIsA(pair.publicKey, parentKey({ parent: parent?.mint ?? null })) === (side === 'A')) return pair; }
}

async function sendAll(launch: Launch, signer: Keypair, what: string): Promise<Receipt[]> {
  const receipts: Receipt[] = [];
  for (const [i, tx] of launch.transactions.entries()) {
    if (i === launch.transactions.length - 1) { const ready = Math.max(...receipts.map(r => r.tx.slot)); while ((await c.getSlot()) <= ready + 1) await nap(100); }
    const r = await send(c, both(launch, tx), signer);
    assert.equal(r.error, null, `${what}, transaction ${i + 1}: ${JSON.stringify(r.error)}\n${r.logs.slice(-12).join('\n')}`);
    note(`${what}, transaction ${i + 1}`, r);
    receipts.push(r);
  }
  return receipts;
}

async function launch(ticker: string, route: CoinRef[], side: 'A' | 'B', firstBuySol: string): Promise<{ coin: CoinRef; launch: Launch; receipts: Receipt[] }> {
  const parent = route.at(-1) ?? null, before = await lamports(launcher);
  const built = await patiently(() => buildLaunch(c, { payer: launcher.publicKey.toBase58(), name: `Test ${ticker}`, ticker, uri: `https://example.com/${ticker}.json`, parent, route, firstBuySol, mint: mintOn(side, parent), keeper: parent ? sealed.publicKey.toBase58() : null }));
  const receipts = await sendAll(built, launcher, `launch ${ticker}`);
  const spent = before - await lamports(launcher), bought = await held(built.coin.mint, launcher);
  assert.equal(sol(spent), sol(BigInt(Math.round((Number(built.costSol) + Number(firstBuySol)) * 1e9))), 'the launch costs what it said');
  assert.ok(bought! - BigInt(built.firstBuyOut) < 100_000n && bought! >= BigInt(built.firstBuyOut), `first buy: said ${built.firstBuyOut}, got ${bought}`);
  assert.equal(await isLive(c, built.coin), true);
  if (parent) for (const wrong of [launcher.publicKey.toBase58(), address(), null]) assert.equal(await isLive(c, { ...built.coin, keeper: wrong }), false, 'only the sealed wallet may have the fee key');
  table.push({ what: `launch ${ticker}, cost in SOL`, bytes: '', 'compute units': built.costSol });
  ok(`${ticker} launched ${route.length + 1} pools out, side ${side}, first buy ${firstBuySol} SOL, cost ${built.costSol} SOL (measured the same), rest of the supply in the launcher's wallet: ${bought! - BigInt(built.firstBuyOut)} base units`);
  return { coin: built.coin, launch: built, receipts };
}

async function trade(who: Keypair, route: CoinRef[], side: Side, amount: bigint, what: string): Promise<{ out: bigint; receipt: Receipt }> {
  const coin = route.at(-1)!.mint, others = route.slice(0, -1).map(x => x.mint), had = (await held(coin, who)) ?? 0n, hadOthers = await Promise.all(others.map(m => held(m, who))), wrapped = await held(NATIVE_MINT.toBase58(), who), hadSol = await lamports(who);
  const built = await patiently(() => buildTrade(c, { payer: who.publicKey.toBase58(), route, side, amount, slippageBps: 100 }));
  const r = await send(c, built.transaction, who);
  assert.equal(r.error, null, `${what}: ${JSON.stringify(r.error)}\n${r.logs.slice(-12).join('\n')}`);
  note(what, r);
  const seen = await parseTrade(c, r.signature, route), now = (await held(coin, who)) ?? 0n, gone = hadSol - await lamports(who), out = BigInt(built.out);
  assert.equal(now - had, side === 'buy' ? out : -amount, 'the wallet has exactly the quoted coins');
  assert.deepEqual(await Promise.all(others.map(m => held(m, who))), hadOthers, 'nothing changes in the coins on the way');
  assert.equal(await held(NATIVE_MINT.toBase58(), who), wrapped, 'SOL the person has wrapped is untouched');
  assert.deepEqual(seen, { trader: who.publicKey.toBase58(), side, coin, solAmount: String(side === 'buy' ? amount : out), tokenAmount: String(side === 'buy' ? out : amount), touched: route.map(x => x.mint) });
  if (side === 'sell') assert.equal(-gone, out - BigInt(r.tx.meta!.fee), 'all SOL arrives, only the network fee is missing');
  const after = await price(route);
  built.perCoin.forEach((p, i) => { near(after[i].priceSol, p.priceAfter, 1e-9, 'the quoted price after the trade'); assert.ok(side === 'buy' ? p.priceAfter > p.priceBefore : p.priceAfter < p.priceBefore); });
  ok(`${what}: ${side === 'buy' ? `${sol(amount)} SOL for ${Number(out) / 1e6} coins` : `${Number(amount) / 1e6} coins for ${sol(out)} SOL`}, pool fees ${built.feeSol} SOL, moved ${built.perCoin.map(p => `${((p.priceAfter / p.priceBefore - 1) * 100).toFixed(2)}%`).join(' > ')}`);
  return { out, receipt: r };
}

async function run(signer: Keypair, instructions: TransactionInstruction[], helpers: Keypair[] = [], tables: AddressLookupTableAccount[] = []): Promise<Receipt> {
  const { blockhash } = await c.getLatestBlockhash();
  const tx = new VersionedTransaction(new TransactionMessage({ payerKey: signer.publicKey, recentBlockhash: blockhash, instructions }).compileToV0Message(tables));
  tx.sign([signer, ...helpers]);
  return send(c, Buffer.from(tx.serialize()).toString('base64'), signer);
}

const launcher = await wallet(c, 100), trader = await wallet(c, 100), whale = await wallet(c, 1000), broke = await wallet(c, 0);

async function test() {
  // ---------------------------------------------------------------- launches, both mint orders on every level
  const { coin: center } = await launch('SNGL', [], 'B', '0');
  const { coin: u1 } = await launch('UNIA', [center], 'A', '0');
  const { coin: u2 } = await launch('UNIB', [center], 'B', '1.5');
  const first = await launch('ORBITA', [center, u1], 'A', '0.5'), o1 = first.coin;
  const seen = await parseTrade(c, first.receipts.at(-1)!.signature, [center, u1, u2, o1]);
  assert.deepEqual(seen, { trader: launcher.publicKey.toBase58(), side: 'buy', coin: o1.mint, solAmount: '500000000', tokenAmount: String(await held(o1.mint, launcher)), touched: [center.mint, u1.mint, o1.mint] });
  ok('a first buy inside a launch is read as a buy of the new coin');

  // ---------------------------------------------------------------- a launch that stops halfway
  const half1 = address(), half = await patiently(() => buildLaunch(c, { payer: launcher.publicKey.toBase58(), name: 'x'.repeat(32), ticker: 'y'.repeat(11), uri: 'z'.repeat(100), parent: u2, route: [center, u2], firstBuySol: '0', mint: mintOn('B', u2), keeper: half1 }));
  for (const tx of half.transactions.slice(0, -1)) { const r = await send(c, both(half, tx), launcher); assert.equal(r.error, null); note('longest name, ticker and link', r); }
  assert.equal(await isLive(c, half.coin), false);
  // a wallet's table gets its address from the time, so the second one has to be made later
  for (const from = await c.getSlot('finalized'); (await c.getSlot('finalized')) === from;) await nap(100);
  const resumed = await patiently(() => resumeLaunch(c, { payer: launcher.publicKey.toBase58(), mint: half.coin.mint, parent: u2, route: [center, u2], firstBuySol: '0.25', keeper: half1 }));
  assert.equal(resumed.transactions.length, 2);
  const beforeResume = await lamports(launcher);
  await sendAll(resumed, launcher, 'resume ORBITB');
  assert.equal(sol(beforeResume - await lamports(launcher)), sol(BigInt(Math.round((Number(resumed.costSol) + 0.25) * 1e9))));
  const o2 = resumed.coin;
  assert.equal(await isLive(c, o2), true);
  await assert.rejects(resumeLaunch(c, { payer: launcher.publicKey.toBase58(), mint: o2.mint, parent: u2, route: [center, u2], firstBuySol: '0', keeper: half1 }), /already has a pool/);
  ok('a launch that stopped halfway carries on, and cannot be carried on twice');
  await launch('OTHER', [], 'A', '2');
  const { coin: far } = await launch('FAR', [center, u1, o1], 'B', '0.1');

  // ---------------------------------------------------------------- starting values
  for (const coin of [center, u1, u2, o1, o2, far]) assert.equal(JSON.stringify(JSON.parse(JSON.stringify(coin))), JSON.stringify(coin));
  const moved = await price([center, u1, u2, o1, o2, far]);
  console.log(`     values in SOL now: ${moved.map(p => p.capSol.toFixed(2)).join(', ')} (every coin started at ${START_CAP_SOL}, tick size 1.2%)`);
  const lone = await patiently(() => buildLaunch(c, { payer: launcher.publicKey.toBase58(), name: 'Late', ticker: 'LATE', uri: 'https://example.com/l', parent: o1, route: [center, u1, o1], firstBuySol: '0', keeper: address() }));
  await sendAll(lone, launcher, 'launch LATE');
  near((await price([center, u1, o1, lone.coin]))[3].capSol, START_CAP_SOL, 0.0061, 'a coin launched late still starts at the same value');
  assert.equal((await patiently(() => readPrices(c, [o1]))).get(o1.mint), null, 'no price without the parents');
  ok('every coin starts at the same value in SOL');

  // ---------------------------------------------------------------- the token itself
  const m = await getMint(c, new PublicKey(half.coin.mint), 'confirmed', TOKEN_2022_PROGRAM_ID), text = await getTokenMetadata(c, new PublicKey(half.coin.mint), 'confirmed', TOKEN_2022_PROGRAM_ID);
  assert.deepEqual([m.supply, m.decimals, m.mintAuthority, m.freezeAuthority], [SUPPLY, 6, null, null]);
  assert.deepEqual([text!.name, text!.symbol, text!.uri, text!.updateAuthority], ['x'.repeat(32), 'y'.repeat(11), 'z'.repeat(100), undefined]);
  ok('1,000,000,000 coins, nobody can make more, freeze them or change the name');

  // ---------------------------------------------------------------- buying and selling through 1, 2 and 3 pools, and 4
  const routes: [string, CoinRef[]][] = [['1 pool', [center]], ['2 pools, side A', [center, u1]], ['2 pools, side B', [center, u2]], ['3 pools, side A', [center, u1, o1]], ['3 pools, side B', [center, u2, o2]], ['4 pools', [center, u1, o1, far]]];
  for (const [what, route] of routes) {
    const { out } = await trade(trader, route, 'buy', 1_000_000_000n, `buy through ${what}`);
    await trade(trader, route, 'sell', out / 3n, `sell a third through ${what}`);
    await trade(trader, route, 'sell', out - out / 3n, `sell the rest through ${what}`);
  }
  // Somebody who holds the coins on the way and has wrapped SOL of his own.
  await run(trader, [openAta(NATIVE_MINT, trader), SystemProgram.transfer({ fromPubkey: trader.publicKey, toPubkey: ata(NATIVE_MINT, trader), lamports: 7_000_000 }), createSyncNativeInstruction(ata(NATIVE_MINT, trader))]);
  await trade(trader, [center, u1], 'buy', 300_000_000n, 'buy a middle coin');
  const { out: mine } = await trade(trader, [center, u1, o1], 'buy', 123_456_789n, 'buy while holding a middle coin and wrapped SOL');
  await trade(trader, [center, u1, o1], 'sell', mine, 'sell while holding a middle coin and wrapped SOL');
  ok('holdings in middle coins and wrapped SOL stay exactly as they were');

  // ---------------------------------------------------------------- the price moves before the trade lands
  for (const side of ['buy', 'sell'] as const) {
    const route = [center, u2, o2];
    if (side === 'sell') await trade(trader, route, 'buy', 400_000_000n, 'buy before the slippage test');
    const amount = side === 'buy' ? 500_000_000n : (await held(o2.mint, trader))!;
    const late = await patiently(() => buildTrade(c, { payer: trader.publicKey.toBase58(), route, side, amount, slippageBps: 300 }));
    if (side === 'buy') await trade(whale, route, 'buy', 5_000_000_000n, 'a whale buys first'); else await trade(whale, route, 'sell', (await held(o2.mint, whale))!, 'a whale sells first');
    const had = [await held(o2.mint, trader), await lamports(trader)] as const, r = await send(c, late.transaction, trader);
    assert.ok(r.error && r.logs.some(line => line.includes('TooLittleOutputReceived')), JSON.stringify(r.error));
    assert.deepEqual([await held(o2.mint, trader), (await lamports(trader)) + BigInt(r.tx.meta!.fee)], [...had]);
    assert.equal(await parseTrade(c, r.signature, route), null);
    ok(`a ${side} fails when the price moved too far, and only the network fee is gone`);
  }

  // ---------------------------------------------------------------- other people's liquidity in our pool
  await trade(whale, [center, u1], 'buy', 3_000_000_000n, 'the whale buys a universe coin');
  const state = PoolInfoLayout.decode((await c.getAccountInfo(new PublicKey(u1.pool)))!.data), nft = Keypair.generate(), u1Key = new PublicKey(u1.mint), at = poolAddresses(u1Key, new PublicKey(center.mint), u1);
  const low = arrayStart(state.tickCurrent) + 7200, high = low + 7200, arrayAt = (tick: number) => getPdaTickArrayAddress(CLMM_PROGRAM_ID, at.pool, arrayStart(tick)).publicKey;
  const theirs = await run(whale, [
    openAta(center.mint, whale),
    ClmmInstrument.openPositionWithToken22NftInstruction(CLMM_PROGRAM_ID, whale.publicKey, at.pool, whale.publicKey, nft.publicKey, getAssociatedTokenAddressSync(nft.publicKey, whale.publicKey, false, TOKEN_2022_PROGRAM_ID), getPdaProtocolPositionAddress(CLMM_PROGRAM_ID, at.pool, low, high).publicKey,
      arrayAt(low), arrayAt(high), getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, nft.publicKey).publicKey, ata(u1.mint, whale), ata(center.mint, whale), at.vaultA, at.vaultB, at.mintA, at.mintB,
      low, high, arrayStart(low), arrayStart(high), new BN(0), new BN((await held(u1.mint, whale))!.toString()), new BN(0), false, true),
  ], [nft]);
  assert.equal(theirs.error, null, theirs.logs.slice(-8).join('\n'));
  assert.equal(await parseTrade(c, theirs.signature, [center, u1]), null, 'adding liquidity is not a trade');
  const { out: through } = await trade(trader, [center, u1, o1], 'buy', 40_000_000_000n, 'a large buy across somebody else’s liquidity');
  await trade(trader, [center, u1, o1], 'sell', through, 'and back');

  // ---------------------------------------------------------------- the launcher can take neither the pool nor the fee key. The fees only move when the sealed wallet signs
  const position = new PublicKey(u1.position), positionId = getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, position).publicKey, feeKey = new PublicKey(u1.feeKey), lockId = getPdaLockClPositionIdV2(CLMM_LOCK_PROGRAM_ID, feeKey).publicKey, lockedNft = getAssociatedTokenAddressSync(position, CLMM_LOCK_AUTH_ID, true, TOKEN_2022_PROGRAM_ID);
  const [nftInfo, lockInfo, positionInfo] = await c.getMultipleAccountsInfo([lockedNft, lockId, positionId]);
  assert.equal(AccountLayout.decode(nftInfo!.data).amount, 1n);
  const lock = LockClPositionLayoutV2.decode(lockInfo!.data), locked = PersonalPositionLayout.decode(positionInfo!.data);
  assert.ok(lockInfo!.owner.equals(CLMM_LOCK_PROGRAM_ID) && lock.positionId.equals(positionId) && lock.lockNftMint.equals(feeKey));
  assert.equal(AccountLayout.decode((await c.getAccountInfo(getAssociatedTokenAddressSync(feeKey, sealed.publicKey)))!.data).amount, 1n);
  const accounts = [openAta(center.mint, launcher), openAta(u1.mint, launcher)];
  const takeOut = (owner: Keypair, nftAccount: PublicKey, id: PublicKey, range: { tickLower: number; tickUpper: number }, liquidity: BN) => ClmmInstrument.decreaseLiquidityV2Instruction(
    CLMM_PROGRAM_ID, owner.publicKey, nftAccount, id, at.pool, getPdaProtocolPositionAddress(CLMM_PROGRAM_ID, at.pool, range.tickLower, range.tickUpper).publicKey, arrayAt(range.tickLower), arrayAt(range.tickUpper),
    ata(at.mintA, owner), ata(at.mintB, owner), at.vaultA, at.vaultB, at.mintA, at.mintB, [], liquidity, new BN(0), new BN(0));
  const theirId = getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, nft.publicKey).publicKey, theirLiquidity = PersonalPositionLayout.decode((await c.getAccountInfo(theirId))!.data).liquidity;
  const free = await run(whale, [takeOut(whale, getAssociatedTokenAddressSync(nft.publicKey, whale.publicKey, false, TOKEN_2022_PROGRAM_ID), theirId, { tickLower: low, tickUpper: high }, theirLiquidity)]);
  assert.equal(free.error, null, 'an ordinary position can be taken out, so the same call failing below means the lock works');
  const pull = await run(launcher, [...accounts, takeOut(launcher, lockedNft, positionId, u1, locked.liquidity)]);
  assert.ok(pull.error, 'the launcher pulled the pool empty');
  console.log(`     pulling the position: ${pull.logs.find(line => /Error Code|failed/.test(line))}`);
  await run(launcher, accounts); const had = (await held(center.mint, launcher))!;
  assert.ok((await launcherOf(c, u1)).equals(launcher.publicKey), 'the lock remembers who launched it');
  const pending = await pendingFees(c, [center, u1]); assert.ok(pending.coin === 0n && pending.parent > 0n && pending.worth > 0n);
  const rent = await c.getMinimumBalanceForRentExemption(165), look = (owner: Keypair) => readPurse(c, [center, u1], owner.publicKey, launcher.publicKey), take = async (owner: Keypair) => { const p = await look(owner), { steps, parts } = await payoutSteps(u1, owner.publicKey, launcher.publicKey, TABLE['human in charge, slices 1 to 5'], p, rent); return { parts, r: await run(owner, steps, [], p.tables) }; };
  assert.ok((await take(launcher)).r.error, 'the launcher took the fees himself');
  const { parts, r: harvest } = await take(sealed);
  assert.equal(harvest.error, null, harvest.logs.slice(-8).join('\n'));
  assert.equal((await held(center.mint, launcher))! - had, parts.human); assert.equal(AccountLayout.decode((await c.getAccountInfo(await tillOf(sealed.publicKey)))!.data).amount, parts.rest);
  assert.equal(await parseTrade(c, harvest.signature, [center, u1]), null, 'collecting fees is not a trade');
  const still = PersonalPositionLayout.decode((await c.getAccountInfo(positionId))!.data);
  assert.equal(still.liquidity.toString(), locked.liquidity.toString());
  ok('the position is locked: only the sealed wallet can collect the fees, and nobody can take the liquidity');

  // ---------------------------------------------------------------- plain words when something is wrong
  const buy = (o: object) => buildTrade(c, { payer: trader.publicKey.toBase58(), route: [center], side: 'buy', amount: '1000000', slippageBps: 100, ...o } as Parameters<typeof buildTrade>[1]);
  await assert.rejects(buy({ payer: broke.publicKey.toBase58() }), /This wallet has no SOL/);
  await assert.rejects(buy({ amount: 5_000_000_000_000n }), /This wallet has [\d.]+ SOL\. This needs about/);
  await assert.rejects(buy({ side: 'sell', route: [center, u2] }), /doesn't hold/);
  await assert.rejects(buy({ amount: '1' }), /too small/);
  await assert.rejects(buy({ route: [u1] }), /do not follow each other/);
  await assert.rejects(loadRoute(c, [{ ...center, pool: u1.pool }], []), /does not belong/);
  await assert.rejects(buildLaunch(c, { payer: broke.publicKey.toBase58(), name: 'A', ticker: 'A', uri: 'https://example.com', parent: null, route: [], firstBuySol: '0', keeper: null }), /This wallet has no SOL/);
  await assert.rejects(buildLaunch(c, { payer: launcher.publicKey.toBase58(), name: 'A', ticker: 'A', uri: 'https://example.com', parent: far, route: [center, u1, o1, far], firstBuySol: '0', keeper: address() }), /too far from the center/);
  ok('wrong input gets a plain answer');
}

let failed = false;
try { await test(); } catch (error) { failed = true; console.error(error); } finally { await net.stop(); }
console.table(table);
console.log(`${failed ? 'FAILED' : 'ALL GOOD'} in ${Math.round((Date.now() - began) / 1000)} s, surfpool stopped`);
process.exit(failed ? 1 : 0);
