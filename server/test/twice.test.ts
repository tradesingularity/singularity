// What two Solana connections have to agree on, and a list that somebody made very long. No network needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ACCOUNT_SIZE, AccountLayout, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { CLMM_PROGRAM_ID, PoolInfoLayout } from '@raydium-io/raydium-sdk-v2';
import { Keypair, PublicKey, SystemProgram, type AccountInfo, type Connection } from '@solana/web3.js';
import { COIN_PROGRAM } from '../src/chain/tx.ts';
import type { CoinRef } from '../src/chain/types.ts';
import { Human } from '../src/keeper/human.ts';
import { same } from '../src/keeper/twice.ts';

const key = () => Keypair.generate().publicKey, any = key(), info = (owner: PublicKey, data: Buffer, lamports = 1): AccountInfo<Buffer> => ({ owner, data, lamports, executable: false }), copy = (x: AccountInfo<Buffer>, change: (d: Buffer) => void) => { const data = Buffer.from(x.data); change(data); return { ...x, data }; };

test('money that a stranger sends does not make them differ', () => {
  assert.ok(same(any, info(SystemProgram.programId, Buffer.alloc(0), 5), info(SystemProgram.programId, Buffer.alloc(0), 6))); assert.ok(!same(any, info(SystemProgram.programId, Buffer.alloc(0)), info(COIN_PROGRAM, Buffer.alloc(0)))); assert.ok(!same(any, info(SystemProgram.programId, Buffer.alloc(0)), null));
  for (const owner of [COIN_PROGRAM, TOKEN_PROGRAM_ID]) { const mine = info(owner, Buffer.alloc(ACCOUNT_SIZE)), more = copy(mine, d => d.writeBigUInt64LE(7n, AccountLayout.offsetOf('amount')!)), theirs = copy(mine, d => key().toBuffer().copy(d, AccountLayout.offsetOf('owner')!)); if (owner.equals(COIN_PROGRAM)) assert.ok(same(any, mine, more)); assert.ok(!same(any, mine, theirs)); }
});
test('another price, or a pool that is nearly empty, does', () => {
  const at = (f: 'sqrtPriceX64' | 'liquidity') => PoolInfoLayout.offsetOf(f)!, pool = copy(info(CLMM_PROGRAM_ID, Buffer.alloc(PoolInfoLayout.span)), d => { d.writeBigUInt64LE(1_000_000_000n, at('sqrtPriceX64')); d.writeBigUInt64LE(5_000_000_000n, at('liquidity')); }), set = (f: 'sqrtPriceX64' | 'liquidity', n: bigint) => copy(pool, d => d.writeBigUInt64LE(n, at(f)));
  assert.ok(same(any, pool, pool)); assert.ok(same(any, pool, set('sqrtPriceX64', 1_005_000_000n))); assert.ok(!same(any, pool, set('sqrtPriceX64', 1_100_000_000n))); assert.ok(same(any, pool, set('liquidity', 5_200_000_000n))); assert.ok(!same(any, pool, set('liquidity', 1_000_000n)));
});

/** A connection with a list of transactions in memory. The newest comes first. */
function memory(list: { signature: string; slot: number; signed?: boolean; units?: [bigint, bigint] }[], him: PublicKey, mint: string, now: () => bigint) {
  const by = new Map(list.map((s, i) => [s.signature, i])), me = { asked: 0, read: 0 }, balance = (units: bigint) => [{ accountIndex: 1, mint, owner: him.toBase58(), uiTokenAmount: { amount: String(units) } }];
  const c = {
    getSignaturesForAddress: async (_: PublicKey, o: { before?: string; until?: string; limit: number }) => { me.asked++; const from = o.before ? by.get(o.before)! + 1 : 0, end = o.until ? by.get(o.until)! : list.length; return list.slice(from, Math.min(end, from + o.limit)).map(s => ({ signature: s.signature, slot: s.slot, err: null, memo: null, blockTime: s.slot })); },
    getTransaction: async (signature: string) => { me.read++; const s = list[by.get(signature)!], keys = [s.signed ? him : any, him]; return { slot: s.slot, blockTime: s.slot, meta: { err: null, loadedAddresses: undefined, preTokenBalances: s.units ? balance(s.units[0]) : [], postTokenBalances: s.units ? balance(s.units[1]) : [] }, transaction: { message: { staticAccountKeys: keys, header: { numRequiredSignatures: 1 }, getAccountKeys: () => ({ get: (i: number) => keys[i] }) } } }; },
    getTokenAccountsByOwner: async () => { const data = Buffer.alloc(ACCOUNT_SIZE); data.writeBigUInt64LE(now(), AccountLayout.offsetOf('amount')!); return { context: { slot: 1e6 }, value: [{ pubkey: him, account: { data } }] }; },
  };
  return Object.assign(me, { c: c as unknown as Connection });
}
test('a list that somebody made very long is still read to its end', async () => {
  const him = key(), mint = key().toBase58(), SPAM = 14_000, sale = { signature: 'sale', slot: 60, signed: true, units: [10n, 4n] as [bigint, bigint] }, list = [...Array.from({ length: SPAM }, (_, i) => ({ signature: `spam${i}`, slot: 100 + SPAM - i })), sale, { signature: 'open', slot: 50, signed: true }];
  const a = memory(list, him, mint, () => 9n), b = memory(list, him, mint, () => 9n), h = new Human(a.c, b.c, { mint } as CoinRef, him, { signature: 'open', slot: 50, at: 50 });
  await h.look(); assert.ok(!h.fewer && !h.fine, 'not everything is read yet, so it is no silence'); assert.ok(a.asked <= 14, `one look asks only so much: ${a.asked}`);
  let looks = 1; while (!h.fine && looks < 400) { await h.look(); looks++; } assert.ok(h.fine, `it got to the end after ${looks} looks`); assert.ok(h.fewer, 'and found the old sale'); assert.ok(h.sign === 60);
  list.unshift({ signature: 'gm', slot: 20_000, signed: true }); const before = a.asked; for (const m of [a, b]) Object.assign(m.c, memory(list, him, mint, () => 9n).c); await h.look(); assert.deepEqual([h.fine, Number(h.sign)], [true, 20_000], 'after that one look is enough again'); assert.equal(a.asked, before);
});
