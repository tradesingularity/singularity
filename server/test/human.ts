// Watching the wallet that launched a coin: every side road of a sale, strangers, signs of life, and two connections that tell different things.   node test/human.ts   (under a minute, fake money only)
import { Connection, Keypair, PublicKey, SystemProgram } from '@solana/web3.js';
import { ACCOUNT_SIZE, AuthorityType, createApproveInstruction, createAssociatedTokenAccountIdempotentInstruction, createBurnInstruction, createCloseAccountInstruction, createInitializeAccount3Instruction, createSetAuthorityInstruction, createTransferCheckedInstruction } from '@solana/spl-token';
import { launcherOf } from '../src/chain/fees.ts';
import { COIN_PROGRAM, ataOf } from '../src/chain/tx.ts';
import type { CoinRef } from '../src/chain/types.ts';
import { Human, openingOf } from '../src/keeper/human.ts';
import { counter, held, put, run, trade } from './coins.ts';
import { nap, startSurfnet, wallet } from './surfnet.ts';

const { ok, end } = counter(), net = await startSurfnet(), c = net.connection; let code = 1;
/** The second connection. It can hide transactions, show old balances, or not answer at all. */
class Other extends Connection {
  hide = new Set<string>(); down = false; stale: bigint | null = null;
  private alive() { if (this.down) throw new Error('This connection is down.'); }
  override getTransaction = ((...a: Parameters<Connection['getTransaction']>) => { this.alive(); return this.hide.has(a[0]) ? Promise.resolve(null) : Connection.prototype.getTransaction.apply(this, a); }) as Connection['getTransaction'];
  override async getSignaturesForAddress(...a: Parameters<Connection['getSignaturesForAddress']>) { this.alive(); return (await super.getSignaturesForAddress(...a)).filter(s => !this.hide.has(s.signature)); }
  override async getTokenAccountsByOwner(...a: Parameters<Connection['getTokenAccountsByOwner']>) { this.alive(); const r = await super.getTokenAccountsByOwner(...a); if (this.stale !== null) for (const v of r.value) (v.account.data as Buffer).writeBigUInt64LE(this.stale, 64); return r; }
}
try {
  const maker = await wallet(c, 50), bob = await wallet(c, 200), center = (await put(c, maker, 'Singularity', [], null)).ref;
  const coin = async (name: string, first = '1') => {
    const he = await wallet(c, 20), { ref } = await put(c, he, name, [center], Keypair.generate().publicKey, { first }), mint = new PublicKey(ref.mint), other = new Other(c.rpcEndpoint, 'confirmed'), human = new Human(c, other, ref, await launcherOf(c, ref), await openingOf(c, ref)), ata = ataOf(mint, he.publicKey), n = await held(c, ref.mint, he.publicKey);
    return { he, ref, mint, human, other, ata, n, route: [center, ref] as CoinRef[] };
  };
  /** surfpool's lists are half a second late */
  const look = async (h: Human) => { await nap(900); await h.look(); return h; }, to = (mint: PublicKey, who: PublicKey, payer: PublicKey) => createAssociatedTokenAccountIdempotentInstruction(payer, ataOf(mint, who), who, mint, COIN_PROGRAM), good = (r: { error: unknown; logs: string[] }) => { if (r.error) throw new Error(`${JSON.stringify(r.error)} ${r.logs.slice(-4).join(' ')}`); return r; };

  { // ---------------------------------------------------------------- what changes nothing
    const x = await coin('Calm'); await look(x.human); ok('a new coin with a first buy: he has not sold, and the launch is his first sign', !x.human.fewer && x.human.fine && x.human.sign > 0, new Date(x.human.sign * 1000).toISOString());
    await trade(c, bob, x.route, 'buy', 500_000_000n); good(await run(c, bob, [createTransferCheckedInstruction(ataOf(x.mint, bob.publicKey), x.mint, x.ata, bob.publicKey, 1_000_000n, 6, [], COIN_PROGRAM)])); await look(x.human); ok('a stranger sends him coins: nothing changes', !x.human.fewer && x.human.fine);
    const second = await PublicKey.createWithSeed(x.he.publicKey, 'second', COIN_PROGRAM), move = createTransferCheckedInstruction(x.ata, x.mint, second, x.he.publicKey, x.n / 2n, 6, [], COIN_PROGRAM); good(await run(c, x.he, [SystemProgram.createAccountWithSeed({ fromPubkey: x.he.publicKey, basePubkey: x.he.publicKey, seed: 'second', newAccountPubkey: second, lamports: await c.getMinimumBalanceForRentExemption(ACCOUNT_SIZE), space: ACCOUNT_SIZE, programId: COIN_PROGRAM }), createInitializeAccount3Instruction(second, x.mint, x.he.publicKey, COIN_PROGRAM), move]));
    const before = x.human.sign; await look(x.human); ok('he moves coins between two accounts of his own: nothing changes, and it is a sign of life', !x.human.fewer && x.human.fine && x.human.sign >= before);
    good(await run(c, x.he, [createSetAuthorityInstruction(second, x.he.publicKey, AuthorityType.AccountOwner, bob.publicKey, [], COIN_PROGRAM)])); await look(x.human); ok('he gives that second account away: his coins became fewer', x.human.fewer);
  }
  { // ---------------------------------------------------------------- signs of life
    const x = await coin('Signs'); await nap(1200); await look(x.human); const first = x.human.sign; await nap(1100); await run(c, bob, [SystemProgram.transfer({ fromPubkey: bob.publicKey, toPubkey: x.he.publicKey, lamports: 5000 })]); await look(x.human); ok('somebody else sends him SOL: that is no sign of his', x.human.sign === first);
    await nap(1100); good(await run(c, x.he, [SystemProgram.transfer({ fromPubkey: x.he.publicKey, toPubkey: bob.publicKey, lamports: 5000 })])); await look(x.human); const second = x.human.sign; ok('any transaction he signs is one', second > first && !x.human.fewer);
    await nap(1100); const r = await run(c, x.he, [SystemProgram.transfer({ fromPubkey: x.he.publicKey, toPubkey: bob.publicKey, lamports: 1e15 })]); await look(x.human); ok('also one that failed', !!r.error && x.human.sign > second);
  }
  const sold = async (name: string, what: string, act: (x: Awaited<ReturnType<typeof coin>>) => Promise<unknown>) => { const x = await coin(name); await look(x.human); const calm = !x.human.fewer && x.human.fine; await act(x); await look(x.human); ok(what, calm && x.human.fewer); };
  await sold('Sale', 'he sells one single coin here', x => trade(c, x.he, x.route, 'sell', 1_000_000n));
  await sold('Send', 'he sends one unit to another wallet', async x => good(await run(c, x.he, [to(x.mint, bob.publicKey, x.he.publicKey), createTransferCheckedInstruction(x.ata, x.mint, ataOf(x.mint, bob.publicKey), x.he.publicKey, 1n, 6, [], COIN_PROGRAM)])));
  await sold('Burn', 'he burns everything and closes the account', async x => good(await run(c, x.he, [createBurnInstruction(x.ata, x.mint, x.he.publicKey, x.n, [], COIN_PROGRAM), createCloseAccountInstruction(x.ata, x.he.publicKey, x.he.publicKey, [], COIN_PROGRAM)])));
  await sold('Back', 'he sells and buys back more between two looks', async x => { await trade(c, x.he, x.route, 'sell', x.n / 3n); await trade(c, x.he, x.route, 'buy', 3_000_000_000n); if ((await held(c, x.ref.mint, x.he.publicKey)) <= x.n) throw new Error('He should have more now.'); });
  await sold('Helper', 'somebody he allowed moves his coins, without his signature', async x => { good(await run(c, x.he, [createApproveInstruction(x.ata, bob.publicKey, x.he.publicKey, 5_000n, [], COIN_PROGRAM)])); good(await run(c, bob, [to(x.mint, bob.publicKey, bob.publicKey), createTransferCheckedInstruction(x.ata, x.mint, ataOf(x.mint, bob.publicKey), bob.publicKey, 5_000n, 6, [], COIN_PROGRAM)])); });

  { // ---------------------------------------------------------------- a keeper that starts from nothing
    const x = await coin('Late'); await trade(c, x.he, x.route, 'sell', 1_000_000n); await trade(c, x.he, x.route, 'buy', 1_000_000_000n); await nap(900); const late = new Human(c, c, x.ref, x.he.publicKey, await openingOf(c, x.ref)); await late.look(); ok('a keeper that starts long after a sale still finds it', late.fewer && late.fine);
  }
  { // ---------------------------------------------------------------- two connections that tell different things
    const x = await coin('Lies'); await look(x.human); const t = await trade(c, x.he, x.route, 'sell', 1_000_000n); await trade(c, x.he, x.route, 'buy', 1_000_000_000n); x.other.hide.add(t.receipt.signature); await look(x.human); ok('one connection hides a sale: no betrayal yet, and nothing counts as silence', !x.human.fewer && !x.human.fine);
    await look(x.human); ok('that stays so for as long as they disagree', !x.human.fewer && !x.human.fine); x.other.hide.clear(); await look(x.human); ok('when both say so it is one', x.human.fewer && x.human.fine);
    const y = await coin('Stale'); await look(y.human); y.other.stale = 1n; await look(y.human); ok('one connection says that his coins are gone: nothing happens', !y.human.fewer && !y.human.fine); y.other.stale = null; y.other.down = true; await y.human.look().catch(() => {}); ok('one connection is down: nothing happens, and it is no silence', !y.human.fewer && !y.human.fine); y.other.down = false; await look(y.human); ok('both are back: everything is fine again', !y.human.fewer && y.human.fine);
  }
} catch (x) { ok('stopped', false, x); } finally { await net.stop(); code = end(); } process.exit(code);
