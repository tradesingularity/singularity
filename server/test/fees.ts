// The new kind of pool on Raydium's real program: fees only in the parent, taken out and split to the last unit.   node test/fees.ts   (under a minute, fake money only)
import { Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { ACCOUNT_SIZE, ExtensionType, createBurnInstruction, createCloseAccountInstruction, createEnableRequiredMemoTransfersInstruction, createReallocateInstruction } from '@solana/spl-token';
import { PoolInfoLayout } from '@raydium-io/raydium-sdk-v2';
import { SINGULARITY_WALLET } from '../src/chain/config.ts';
import { costSteps, launcherOf, missing, payoutSteps, pendingFees, readPurse, tillOf } from '../src/chain/fees.ts';
import { coinIsA } from '../src/chain/pool.ts';
import { launchCost } from '../src/chain/launch.ts';
import { isLive, nameOf } from '../src/chain/read.ts';
import { TABLE, split } from '../src/chain/rules.ts';
import { COIN_PROGRAM, ataOf } from '../src/chain/tx.ts';
import { counter, held, put, run, trade } from './coins.ts';
import { startSurfnet, wallet } from './surfnet.ts';

const { ok, end } = counter(), net = await startSurfnet(), c = net.connection; let code = 1;
try {
  const maker = await wallet(c, 100), ann = await wallet(c, 100), bob = await wallet(c, 500), rent = await c.getMinimumBalanceForRentExemption(ACCOUNT_SIZE);
  const center = await put(c, maker, 'Singularity', [], null), C = new PublicKey(center.ref.mint); ok('the center opens, and has nothing to choose', await isLive(c, center.ref), `${center.launch.costSol} SOL`);
  const most = Number(await launchCost(c, center.ref)); const on = (side: 'A' | 'B') => { for (; ;) { const k = Keypair.generate(); if (coinIsA(k.publicKey, C) === (side === 'A')) return k; } };
  for (const side of ['A', 'B'] as const) {
    const sealed = Keypair.generate(), me = sealed.publicKey, mission = side === 'A' ? `${'Tell one short story every evening. '.repeat(4).slice(0, 119)}!` : '', l = await put(c, ann, `Coin${side}`, [center.ref], me, { mint: on(side), first: '1', point: side === 'A' ? 'early' : undefined, silent: side === 'A' ? 24 : undefined, mission }), { ref } = l, mint = new PublicKey(ref.mint), route = [center.ref, ref];
    ok(`side ${side}: a coin opens with its choices inside`, await isLive(c, ref, { name: `Coin${side}`, ticker: `COIN${side}` }), `${l.launch.costSol} SOL, ${l.receipts.map(r => `${r.bytes} bytes ${r.units} units`).join(', ')}`); ok('and costs a little less than the page says', +l.launch.costSol <= most && most - +l.launch.costSol < 0.008, `${most} SOL`);
    const chosen = nameOf((await c.getAccountInfo(mint))!, mint)?.chosen; ok('they can be read from the chain, and are the defaults where nothing was chosen', JSON.stringify(chosen) === JSON.stringify(side === 'A' ? { point: 'early', mission, silent: 24 } : { point: 'graduation', mission: '', silent: 72 }), JSON.stringify(chosen).slice(0, 80));
    const pool = PoolInfoLayout.decode((await c.getAccountInfo(new PublicKey(ref.pool)))!.data); ok('the pool takes its fees only in the parent', pool.feeOn === (side === 'A' ? 2 : 1)); ok('the lock remembers who launched it', (await launcherOf(c, ref)).equals(ann.publicKey));

    // ---------------------------------------------------------------- quotes and trades to the unit, both directions
    const b = await trade(c, bob, route, 'buy', 3_000_000_000n), got = await held(c, ref.mint, bob.publicKey), sol = await c.getBalance(bob.publicKey), s = await trade(c, bob, route, 'sell', got / 2n); ok('a buy and a sell give exactly what the quote said', got === BigInt(b.out) && (await c.getBalance(bob.publicKey)) - sol === Number(s.out) - s.receipt.tx.meta!.fee, `fees ${b.feeSol} and ${s.feeSol} SOL`);
    const f = await pendingFees(c, route); ok('fees wait only in the parent', f.coin === 0n && f.parent > 0n && f.worth > 0n, `${f.parent} units, ${Number(f.worth) / 1e9} SOL`);

    // ---------------------------------------------------------------- the till and the split
    await run(c, bob, [SystemProgram.transfer({ fromPubkey: bob.publicKey, toPubkey: me, lamports: 20_000_000 }), SystemProgram.transfer({ fromPubkey: bob.publicKey, toPubkey: await tillOf(me), lamports: 1_500_000 })]); // a stranger was at the place of the till first
    const pay = async (share: keyof typeof TABLE, who = sealed) => { const p = await readPurse(c, route, me, ann.publicKey), { steps, parts } = await payoutSteps(ref, me, ann.publicKey, TABLE[share], p, rent), at = [ann.publicKey, me, SINGULARITY_WALLET], had = await Promise.all(at.map(x => held(c, C.toBase58(), x))), before = await c.getBalance(me), r = await run(c, who, steps, { tables: p.tables, units: 400_000 }), now = await Promise.all(at.map(x => held(c, C.toBase58(), x))), after = await readPurse(c, route, me, ann.publicKey); return { r, p, parts, open: missing(p, TABLE[share]), got: now.map((x, i) => x - had[i]), till: after.till, waiting: after.waiting.parent, cost: before - await c.getBalance(me) }; };
    const thief = await pay('human in charge, slices 1 to 5', ann).then(x => x.r.error, x => String(x)); ok('the launcher cannot take the fees himself', thief, String(thief).slice(0, 80));
    const one = await pay('human in charge, slices 1 to 5'); ok('first payout, 80 to the human and 20 to Singularity, to the last unit', !one.r.error && one.got.join() === [one.parts.human, 0n, one.parts.singularity].join() && one.parts.human + one.parts.singularity + one.till === f.parent && one.waiting === 0n && one.parts.human === split(f.parent, TABLE['human in charge, slices 1 to 5']).human, one.r.error ? one.r.logs.slice(-6).join('\n') : `${one.r.bytes} bytes, ${one.r.units} units, opened ${one.open} accounts for ${one.cost / 1e9} SOL, ${one.till} left in the till`);
    for (const row of ['human in charge, from slice 6', 'Ascension or Day one', 'Betrayal, Silence, or sold later'] as const) {
      await trade(c, bob, route, 'buy', 700_000_001n); const before = await pendingFees(c, route), x = await pay(row), all = x.p.till + before.parent; ok(row, !x.r.error && x.got.join() === [x.parts.human, x.parts.ai, x.parts.singularity].join() && x.parts.human + x.parts.ai + x.parts.singularity === all && x.till === 0n && x.waiting === 0n, x.r.error ? x.r.logs.slice(-6).join('\n') : `${x.parts.human} + ${x.parts.ai} + ${x.parts.singularity} = ${all}, ${x.r.units} units, ${x.cost / 1e9} SOL`);
    }
    // somebody trades between our look and the payout: what came in later waits in the till
    { await trade(c, bob, route, 'buy', 500_000_000n); const p = await readPurse(c, route, me, ann.publicKey), { steps, parts } = await payoutSteps(ref, me, ann.publicKey, TABLE['Ascension or Day one'], p, rent), mine = await held(c, C.toBase58(), me); await trade(c, bob, route, 'buy', 900_000_000n); const all = (await pendingFees(c, route)).parent, r = await run(c, sealed, steps, { tables: p.tables, units: 400_000 }), q = await readPurse(c, route, me, ann.publicKey); ok("fees that come in at the last moment wait in the till, apart from the AI's own money", !r.error && q.till === all - p.waiting.parent && q.till > 0n && q.mine === mine + parts.ai, `${q.till} in the till`); }

    if (side === 'A') { // ---------------------------------------------------------------- the human makes it hard on purpose
      const his = ataOf(C, ann.publicKey), ask = await run(c, ann, [createReallocateInstruction(his, ann.publicKey, [ExtensionType.MemoTransfer], ann.publicKey, [], COIN_PROGRAM), createEnableRequiredMemoTransfersInstruction(his, ann.publicKey, [], COIN_PROGRAM)]); await trade(c, bob, route, 'buy', 500_000_000n); const x = await pay('Ascension or Day one'); ok('his account asks for a note with every payment: he is paid all the same', !ask.error && !x.r.error && x.got[0] === x.parts.human, x.r.error ? x.r.logs.slice(-5).join('\n') : '');
      const gone = await run(c, ann, [createBurnInstruction(his, C, ann.publicKey, await held(c, C.toBase58(), ann.publicKey), [], COIN_PROGRAM), createCloseAccountInstruction(his, ann.publicKey, ann.publicKey, [], COIN_PROGRAM)]); await trade(c, bob, route, 'buy', 500_000_000n); const y = await pay('Ascension or Day one'); ok('he closed his account: it is opened again', !gone.error && !y.r.error && y.got[0] === y.parts.human, `${y.cost / 1e9} SOL`);
      const had = await held(c, C.toBase58(), SINGULARITY_WALLET), z = await run(c, sealed, costSteps(ref, me, 1_000n, 48, true)); ok('the AI pays for its thinking', !z.error && (await held(c, C.toBase58(), SINGULARITY_WALLET)) - had === 1_000n);
    }
  }
} catch (x) { ok('stopped', false, x); } finally { await net.stop(); code = end(); } process.exit(code);
