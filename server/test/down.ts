// Our server, our page or a Solana connection fails or lies: that is never Silence and never a takeover. node test/down.ts   (about a minute, fake money only)
import { getPdaObservationAccount, CLMM_PROGRAM_ID } from '@raydium-io/raydium-sdk-v2';
import { PublicKey } from '@solana/web3.js';
import { aim } from './aim.ts';
import { travel } from './clock.ts';
import { liar } from './liar.ts';
import { market, type Any } from './market.ts';
import { nap } from './surfnet.ts';

const HOUR = 3600, lines: Awaited<ReturnType<typeof liar>>[] = [], m = await market('down', async rpc => { lines.push(await liar(rpc), await liar(rpc)); return { rpc: lines[0].url, rpc2: lines[1].url }; }), { ok, c, card, until, skip, trade } = m, [a, b] = lines, page = await liar(m.url);
try {
  await m.again.keeper({ pages: page.url }); const [whale, joe, ann] = await Promise.all([3000, 30, 30].map(n => m.wallet(n))), C = (await m.launch(m.maker, 'Singularity')).mint, Q: string = (await m.launch(joe, 'Quiet', C, { silent: 24, firstBuySol: '0.5' })).mint, R: string = (await m.launch(ann, 'Rise', C, { point: 'early', firstBuySol: '0.5' })).mint;
  const left = async () => (await card(Q)).left as number, about = (seconds: number, hours: number) => Math.abs(seconds - hours * HOUR) < 0.1 * HOUR, looks = async (n = 3) => { const k = m.keeper; for (let i = 0; i < n; i++) await k.look().catch(() => {}); }, mine = async () => (await card(Q)).who === 'human' && (await card(R)).who === 'human';
  await until('the keeper to know both', () => m.keeper.known.size === 2); await looks(); await skip(20 * HOUR); ok('20 hours without a sign', await until('it', async () => about(await left(), 4)), `${Math.round((await left()) / 60)} minutes left`);

  // ---------------------------------------------------------------- 30 hours in which something of ours was down
  const outage = async (what: string, off: () => unknown, on: () => unknown) => { await off(); await looks(); await travel(c, 30 * HOUR); await looks(); await on(); await looks(); const ok1 = await until('the same clock as before', async () => about(await left(), 4)); ok(`${what} for 30 hours: nothing happened, and no minute of it counts`, ok1 && (await mine()), `${Math.round((await left()) / 60)} minutes left`); };
  await outage('our whole server was down', () => m.again.stopApp(), () => m.again.app()); await outage('only our page could not be reached', () => { page.down = true; }, () => { page.down = false; });
  await outage('the first Solana connection was down', () => { a.down = true; }, () => { a.down = false; }); await outage('the second one was down', () => { b.down = true; }, () => { b.down = false; }); await outage('both were down', () => { a.down = b.down = true; }, () => { a.down = b.down = false; });

  // ---------------------------------------------------------------- one of them lies
  const pool = m.app.store.coins.get(R)!.ref.pool, history = getPdaObservationAccount(CLMM_PROGRAM_ID, new PublicKey(pool)).publicKey.toBase58(), later = (seconds: number) => (method: string, params: Any[], result: Any) => { if (method !== 'getMultipleAccounts') return; const i = params[0].indexOf('SysvarC1ock11111111111111111111111111111111'); if (i < 0) return; const d = Buffer.from(result.value[i].data[0], 'base64'); d.writeBigInt64LE(d.readBigInt64LE(32) + BigInt(seconds), 32); result.value[i].data[0] = d.toString('base64'); return result; };
  b.change = later(90 * 24 * HOUR); await looks(5); ok('one says that three months went by: nothing happens', await mine()); a.change = later(90 * 24 * HOUR); b.change = null; await looks(5); ok('the other one alone neither', await mine()); a.change = null;
  // every average goes up a hundred times on one side
  const high = (method: string, params: Any[], result: Any) => { if (method !== 'getMultipleAccounts') return; const i = params[0].indexOf(history); if (i < 0 || !result.value[i]) return; const d = Buffer.from(result.value[i].data[0], 'base64'); for (let e = 0; e < 100; e++) { const at = 51 + 44 * e; if (d.readUInt32LE(at)) d.writeBigInt64LE(d.readBigInt64LE(at + 4) * 3n, at + 4); } result.value[i].data[0] = d.toString('base64'); return result; };
  await trade(whale, R, 'buy', '1000000000'); await skip(700); for (const x of [a, b]) { x.change = high; await looks(4); ok('one shows a much higher or lower price than the other: nothing happens', await mine(), `average there $${(await card(R)).average}`); x.change = null; } await looks();
  // one hides everything about the wallet of the human
  const hide = (method: string, _: Any[], result: Any) => (method === 'getSignaturesForAddress' ? [] : method === 'getTransaction' ? null : method === 'getTokenAccountsByOwner' ? { ...result, value: [] } : undefined);
  b.change = hide; await looks(4); ok('one says that all his coins are gone and that he never did anything: no Betrayal', await mine()); await trade(joe, Q, 'sell', '1000000'); await looks(4); ok('he sells while one of them hides it: still nothing', (await card(Q)).who === 'human'); b.change = null; ok('the moment it tells the truth again it is a Betrayal', await until('it', async () => (await card(Q)).how === 'betrayal'));

  // ---------------------------------------------------------------- a value that jumps
  const n = await aim(c, m.app.store.route(R).map(x => x.ref), 300_000 / m.app.watch.solUsd), had = await m.held(whale, R); await trade(whale, R, 'buy', String(n)); await skip(60); await looks(4); await trade(whale, R, 'sell', String((await m.held(whale, R)) - had)); await skip(30); await looks(4); const x = await card(R); ok('fifteen times the takeover point for one minute: no takeover', x.who === 'human' && x.average < 20_000, `average $${x.average}, ${x.slices} slices`);
  await skip(700); await looks(4); ok('and a slice that turned gold on the way stays', (await card(R)).slices === x.slices && (await card(R)).average < x.average, `average $${(await card(R)).average}, ${x.slices} slices`);
  await m.again.stopKeeper(); ok('without a keeper nothing can launch, and it says why', /does not answer right now/.test((await m.launch(ann, 'Later', C)).error)); await nap(300); ok('but people can still trade', (await trade(ann, R, 'buy', '100000000')).signature);
} catch (x) { ok('stopped', false, x); } finally { page.stop(); a.stop(); b.stop(); await m.end(); }
