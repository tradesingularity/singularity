// Tricks found on paper: node test/tricks.ts   (about two minutes, fake money only)
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { createCloseAccountInstruction, createTransferCheckedInstruction } from '@solana/spl-token';
import { SINGULARITY_WALLET } from '../src/chain/config.ts';
import { crossingSteps, markerOf } from '../src/chain/crossing.ts';
import { launcherOf } from '../src/chain/fees.ts';
import { buildLaunch } from '../src/chain/launch.ts';
import { isLive } from '../src/chain/read.ts';
import { DEFAULTS } from '../src/chain/rules.ts';
import { COIN_PROGRAM, ataOf } from '../src/chain/tx.ts';
import type { Mind } from '../src/keeper/mind.ts';
import { Human, openingOf } from '../src/keeper/human.ts';
import { held, open, put, run } from './coins.ts';
import { market, who, type Any } from './market.ts';
import { nap } from './surfnet.ts';

const asked: string[] = [], mind: Mind = { model: 'a test', ask: async (_, tools, __, coin) => { asked.push(coin); return (tools.some(t => t.name === 'collect') ? [{ name: 'collect', args: { why: 'Fees wait.' } }] : [{ name: 'wait', args: { why: 'Nothing to do.' } }]) as never; } };
const m = await market('tricks', () => ({ mind })), { ok, c, get, card, until, skip, trade } = m;
try {
  const [whale, ann, bob, eve, crook] = await Promise.all([3000, 30, 30, 30, 30].map(n => m.wallet(n))), C = (await m.launch(m.maker, 'Singularity')).mint, center = m.app.store.route(C)[0].ref, name = (key: PublicKey, k = crook) => { const step = SystemProgram.transfer({ fromPubkey: k.publicKey, toPubkey: k.publicKey, lamports: 0 }); step.keys.push({ pubkey: key, isSigner: false, isWritable: false }); return step; };

  { // ---------------------------------------------------------------- somebody names the address of the position before the launch
    const l = await buildLaunch(c, { payer: who(ann), keeper: who(Keypair.generate()), name: 'Early', ticker: 'EARLY', uri: 'https://example.com/early.json', parent: center, route: [center], firstBuySol: '1', ...DEFAULTS }), first = await run(c, crook, [name(new PublicKey(l.coin.position))]); if (first.error) throw new Error(JSON.stringify(first.error)); const real = (await open(c, ann, l)).at(-1)!.signature; await nap(1500); const found = await openingOf(c, l.coin), h = new Human(c, c, l.coin, await launcherOf(c, l.coin), found); await h.look();
    ok('a transaction that names the position first is not taken for the launch', found.signature === real); ok('so the launch itself is no sale', !h.fewer && h.fine && (await held(c, l.coin.mint, ann.publicKey)) > 0n);
    ok('a coin with another number of decimals than the chain says is refused', (await isLive(c, l.coin)) && !(await isLive(c, { ...l.coin, decimals: 3 }).catch(() => false)));
  }

  // ---------------------------------------------------------------- 1 lamport to every address that marks a takeover, all the time
  const make = async (k: Keypair, name: string, more: object = {}): Promise<string> => { const l = await m.launch(k, name, C, { firstBuySol: '0.5', ...more }); if (!l.coin) throw new Error(`${name}: ${l.error}`); return l.mint; }, A = await make(ann, 'Drain'), B = await make(bob, 'Dusted');
  await until('both', () => [A, B].every(x => m.keeper.known.has(x))); const me = (x: string) => m.keeper.known.get(x)!.pair.publicKey, marks = await Promise.all((['crossed', 'ended', 'earns'] as const).map(x => markerOf(me(B).toBase58(), x)));
  let dusting = true, sent = 0; const dust = (async () => { while (dusting) { await run(c, crook, marks.map(to => SystemProgram.transfer({ fromPubkey: crook.publicKey, toPubkey: to, lamports: 890_880 + (sent++ % 7) }))).catch(() => {}); } })();
  await until('some dust', () => sent > 12); await nap(3000); ok('money on those addresses is no takeover', (await card(B)).who === 'human'); await trade(bob, B, 'sell', '1000000'); ok('and it doesn’t hold up a real one', await until('Betrayal', async () => (await card(B)).how === 'betrayal')); dusting = false; await dust;
  ok('nor does it hide which transaction it was', !!(await card(B)).crossed.signature && crossingSteps.length > 0, (await card(B)).crossed.signature?.slice(0, 12));

  // ---------------------------------------------------------------- he closes his account after every payout, so that the wallet of the coin opens it again
  const churn = async (x: string, sol = '40000000000') => { await trade(whale, x, 'buy', sol); await trade(whale, x, 'sell', String(await m.held(whale, x))); }, close = async () => { const ata = ataOf(new PublicKey(C), ann.publicKey), n = await held(c, C, ann.publicKey); if (!(await c.getAccountInfo(ata))) return false; if (n) await m.own(ann, [createTransferCheckedInstruction(ata, new PublicKey(C), ataOf(new PublicKey(C), whale.publicKey), ann.publicKey, n, 6, [], COIN_PROGRAM)]); return !(await m.own(ann, [createCloseAccountInstruction(ata, ann.publicKey, ann.publicKey, [], COIN_PROGRAM)])); };
  await trade(whale, C, 'buy', '1000000000'); const start = await c.getBalance(me(A)); let closed = 0, low = start; for (let i = 0; i < 6; i++) { await churn(A, '3000000000'); await skip(86_400 / 2 + 60); await skip(86_400 / 2); await nap(2500); await m.own(ann, [name(ann.publicKey, ann)]); if (await close()) closed++; low = Math.min(low, await c.getBalance(me(A))); if ((await card(A)).who !== 'human') break; }
  ok('what is needed for a takeover always stays', low >= 9_000_000, `${closed} times closed, ${start / 1e9} SOL at first, never less than ${low / 1e9}`);
  const h0 = await held(c, C, SINGULARITY_WALLET);
  if ((await card(A)).who === 'human') { await trade(ann, A, 'sell', '1000000'); } ok('the coin still goes to its AI', await until('it', async () => (await card(A)).who === 'ai')); const p0 = await c.getBalance(me(A)); await churn(A); await skip(31 * 60);
  ok('and that AI can collect its first money', await until('its first money', async () => (await held(c, C, me(A))) > 0n, 60)); ok('Singularity got its part', (await held(c, C, SINGULARITY_WALLET)) > h0); await until('new SOL', async () => (await c.getBalance(me(A))) > p0, 20); ok('and it filled up its SOL for network fees', (await c.getBalance(me(A))) > p0, `${p0 / 1e9} -> ${(await c.getBalance(me(A))) / 1e9}`);

  // ---------------------------------------------------------------- one coin whose launch can't go on, and one that never answers
  const life = (m.keeper as Any).life, finish = life.child.finish; life.child.finish = async () => { throw new Error('The price moved.'); }; const n = asked.filter(x => x === A).length; await skip(31 * 60); ok('a launch that can’t go on doesn’t stop the thoughts', await until('a thought', () => asked.filter(x => x === A).length > n)); life.child.finish = finish;
  const F = await make(bob, 'Hangs'), G = await make(eve, 'Fine'); await until('both', () => [F, G].every(x => m.keeper.known.has(x))); const stuck = m.keeper.known.get(F)!.human as Any, look = stuck.look; let free = () => {}; stuck.look = () => new Promise<void>(done => { free = done; }); await nap(2500); const from = Date.now(); await trade(eve, G, 'sell', '1000000');
  ok('one coin that hangs doesn’t stop the watching of the others', await until('Betrayal', async () => (await card(G)).how === 'betrayal', 50), `${((Date.now() - from) / 1000).toFixed(1)} s`); const again = await make(ann, 'Later'); await until('it', () => m.keeper.known.has(again)); const then = Date.now(); await trade(ann, again, 'sell', '1000000'); ok('and from then on it costs no time at all', (await until('Betrayal', async () => (await card(again)).how === 'betrayal', 50)) && Date.now() - then < 12_000, `${((Date.now() - then) / 1000).toFixed(1)} s`);
  await trade(bob, F, 'sell', '1000000'); delete stuck.look; ok('its own sale is seen when it answers again', look === stuck.look && (free(), await until('Betrayal', async () => (await card(F)).how === 'betrayal', 30)));
} catch (x) { ok('stopped', false, (x as Error).stack ?? x); } finally { await m.end(); }
