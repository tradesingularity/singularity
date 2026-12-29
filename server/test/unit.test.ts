import assert from 'node:assert/strict';
import { test } from 'node:test';
import { MOST, add } from '../src/app/chart.ts';
import { Keypair, PublicKey, type Connection } from '@solana/web3.js';
import { NATIVE_MINT } from '@solana/spl-token';
import { guarded, visitor } from '../src/app/http.ts';
import { START_CAP_SOL, SUPPLY } from '../src/chain/config.ts';
import { baseUnits, checkRoute, label, lamportsToSol, lessSlippage, slippage, solToLamports } from '../src/chain/input.ts';
import { readHistory, slices, worthOf } from '../src/chain/goal.ts';
import { firstBuyOut, priceInParent, pricesInSol, startRange } from '../src/chain/pool.ts';
import { tradeFrom } from '../src/chain/read.ts';
import { feeLamports } from '../src/chain/trade.ts';
import { priority } from '../src/chain/tx.ts';
import type { CoinRef } from '../src/chain/types.ts';

const address = () => Keypair.generate().publicKey.toBase58();
const coin = (parent: string | null): CoinRef => ({ mint: address(), pool: address(), parent, table: null, decimals: 6, tickLower: 0, tickUpper: 443_520, position: address(), feeKey: address(), keeper: address() });

test('amounts keep every digit and refuse everything else', () => {
  assert.equal(baseUnits('18446744073709551615'), 18446744073709551615n);
  assert.equal(baseUnits(5), 5n);
  for (const bad of [0, -1, 1.5, NaN, Infinity, 2 ** 53, '', '1.5', '-1', '1e9', ' 1', '0x10', '18446744073709551616', null, undefined, {}]) assert.throws(() => baseUnits(bad as never), /amount/);
});

test('SOL text', () => {
  assert.equal(solToLamports('0.000000001'), 1n);
  assert.equal(solToLamports('12.5'), 12_500_000_000n);
  assert.equal(solToLamports(0), 0n);
  for (const bad of [0.1, NaN, -1, '-1', '1.0000000001', '.5', '1,5', '']) assert.throws(() => solToLamports(bad as never), /SOL amount/);
  for (const lamports of [0n, 1n, 10n, 1_000_000_000n, 10_000_000_000n, 123_456_789_012n]) assert.equal(solToLamports(lamportsToSol(lamports)), lamports);
});

test('names are measured in bytes', () => {
  assert.equal(label(' Sun ', 'The name', 32), 'Sun');
  assert.equal(label('é'.repeat(5), 'The ticker', 10), 'é'.repeat(5));
  assert.throws(() => label('é'.repeat(6), 'The ticker', 10), /The ticker is too long/);
  for (const bad of ['', '  ', 'a\nb', '\ud800', 5]) assert.throws(() => label(bad, 'The name', 32));
});

test('slippage', () => {
  assert.equal(lessSlippage(1000n, slippage(100)), 990n);
  for (const bad of [-1, 0.5, 10_000, NaN]) assert.throws(() => slippage(bad));
});

test('a route is a chain from SOL outwards', () => {
  const a = coin(null), b = coin(a.mint), c = coin(b.mint);
  assert.equal(checkRoute([a, b, c]).length, 3);
  for (const bad of [[], [b], [a, c], [b, a]]) assert.throws(() => checkRoute(bad));
});

test('the start price gives the same value on both sides of the pool, whatever the parent costs', () => {
  for (const parentCap of [40, 3, 5_000_000]) for (const isA of [true, false]) for (const parentDec of [6, 9]) {
    const parentSol = parentDec === 9 ? 1 : parentCap / 1e9;
    const range = startRange(START_CAP_SOL / 1e9 / parentSol, isA, 6, parentDec);
    const cap = priceInParent(range.sqrtPriceX64, isA, 6, parentDec) * parentSol * 1e9;
    assert.ok(Math.abs(cap / START_CAP_SOL - 1) < 0.0061, `${cap}`);
    assert.equal(isA ? range.tickLower : range.tickUpper, range.startTick);
  }
  assert.throws(() => startRange(1e-30, true, 6, 6), /too extreme/);
});

test('the first buy gets the same on both sides, and never more than the supply', () => {
  const buy = (isA: boolean, amount: bigint) => firstBuyOut(startRange(4e-8, isA, 6, 9), isA, amount).out;
  const a = Number(buy(true, 1_000_000_000n)), b = Number(buy(false, 1_000_000_000n));
  assert.ok(Math.abs(a / b - 1) < 0.013, `${a} ${b}`);
  assert.ok(buy(true, 1_000_000n * 1_000_000_000n) < SUPPLY);
});

test('prices multiply along the route', () => {
  const one = { sqrtPriceX64: 1n << 64n, isA: true, decimals: 6, parentDec: 6 }, four = { ...one, sqrtPriceX64: 2n << 64n };
  assert.deepEqual(pricesInSol([four, one, { ...four, isA: false }]), [4, 4, 1]);
});

test('pool fees in SOL', () => {
  const hop = { kept: 990n, whole: 1000n };
  assert.equal(feeLamports('buy', 1_000_000n, 1n, [hop, hop]), 19_900n);
  assert.equal(feeLamports('sell', 1n, 980_100n, [hop, hop]), 19_900n);
});

test('reading trades from balances', () => {
  const center = coin(null), outer = coin(center.mint), SOL = NATIVE_MINT.toBase58(), user = address(), payer = address();
  const balance = (owner: string, mint: string, amount: number) => ({ accountIndex: 0, owner, mint, uiTokenAmount: { amount: String(amount), decimals: 6, uiAmount: null } });
  const tx = (pre: ReturnType<typeof balance>[], post: ReturnType<typeof balance>[], err: unknown = null) => ({
    meta: { err, preTokenBalances: pre, postTokenBalances: post }, transaction: { message: { getAccountKeys: () => ({ get: () => new PublicKey(payer) }) } },
  }) as never;
  const pools = (sol: number, inner: number, innerPaid: number, coins: number) => [balance(center.pool, SOL, sol), balance(center.pool, center.mint, inner), balance(outer.pool, center.mint, innerPaid), balance(outer.pool, outer.mint, coins)];
  const before = pools(100, 1000, 100, 1000), after = pools(110, 900, 200, 850), all = [center, outer];
  // The user is not the fee payer.
  assert.deepEqual(tradeFrom(tx(before, [...after, balance(user, outer.mint, 150)]), all), { trader: user, side: 'buy', coin: outer.mint, solAmount: '10', tokenAmount: '150', touched: [center.mint, outer.mint] });
  assert.deepEqual(tradeFrom(tx([...after, balance(user, outer.mint, 150)], before), all.toReversed()), { trader: user, side: 'sell', coin: outer.mint, solAmount: '10', tokenAmount: '150', touched: [center.mint, outer.mint] });
  assert.equal(tradeFrom(tx(before, after, { InstructionError: [0, 'x'] }), all), null);
  assert.equal(tradeFrom(null, all), null);
  assert.equal(tradeFrom(tx(before, pools(110, 1100, 100, 1000)), all), null, 'adding liquidity');
  assert.equal(tradeFrom(tx(before, pools(100, 1000, 200, 850)), all)?.solAmount, '0', 'paid with the parent coin, never touched SOL');
});

test('a wallet may add its own safety checks to a trade, and nothing else', () => {
  const guard = 'L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95', ours = { id: 'hash payer', parts: ['a 01', 'b 02', 'b 02'] };
  for (const parts of [ours.parts, ['a 01', `${guard} 05`, 'b 02', 'b 02', `${guard} 06`]]) assert.equal(guarded(ours, { id: ours.id, parts }), true);
  for (const parts of [[], ['a 01', 'b 02'], ['a 01', 'b 02', 'b 02', 'c 03'], ['b 02', 'a 01', 'b 02'], ['a 01', 'b 03', 'b 02'], ['a 01', 'b 02', 'b 02', `${guard}x 05`]]) assert.equal(guarded(ours, { id: ours.id, parts }), false);
  assert.equal(guarded(ours, { id: 'other payer', parts: ours.parts }), false);
});

test('a chart has 240 points at most, evenly apart, and none for the time when the server was off', () => {
  const list: { at: number; usd: number }[] = [], hour = 3_600_000, start = 1e12; let at = start; for (; at < start + 10 * hour; at += 1500) add(list, at, 100 + (at - start) / hour); at += 30 * hour; const off = at; for (; at < off + 60 * hour; at += 4500) add(list, at, 500);
  assert.ok(list.length <= MOST && list.length > MOST * 0.8, `${list.length} points`); assert.equal(list[0].at, start); assert.equal(list.at(-1)!.usd, 500); assert.ok(at - list.at(-1)!.at <= 4500); assert.ok(!list.some(p => p.at > start + 10 * hour && p.at < off), 'nothing is made up');
  const gaps = list.slice(1).map((p, i) => p.at - list[i].at).filter(g => g < 20 * hour).sort((a, b) => a - b); assert.ok(gaps.at(-5)! < gaps[Math.floor(gaps.length / 2)] * 3, 'evenly apart'); assert.ok(list.every((p, i) => !i || p.at > list[i - 1].at)); const few: typeof list = []; add(few, 5, 1.234); add(few, 5, 2); assert.deepEqual(few, [{ at: 5, usd: 2 }]);
});
test('one household is one visitor', () => {
  assert.equal(visitor('2a03:1:2:3:aaaa::1'), visitor('2a03:1:2:3:bbbb:5:6:7'));
  assert.notEqual(visitor('2a03:1:2:3::1'), visitor('2a03:1:2:4::1'));
  assert.deepEqual(['1.2.3.4', '::ffff:1.2.3.4', '::1'].map(visitor), ['1.2.3.4', '::ffff:1.2.3.4', '0:0:0:0']);
});

test('the average over ten minutes: missing minutes, a pump, and a coin that runs far past its point', () => {
  const at = (usd: number) => Math.log(usd * 1e-9 * 1e0) / Math.log(1.0001), way = (list: (number | null)[]) => [{ slices: list.map(x => (x === null ? null : at(x))), isA: true, decimals: 6, parentDec: 6 }], near = (a: number | null, b: number) => assert.ok(a !== null && Math.abs(a / b - 1) < 1e-6, `${a} is not ${b}`), flat = (usd: number) => Array<number>(40).fill(usd);
  near(worthOf(way(flat(20_000)), 50_000).counted, 20_000); assert.deepEqual(worthOf(way([null, ...flat(90_000).slice(1)]), 50_000), { average: null, counted: null });
  const pump = worthOf(way([...flat(5_000).slice(1), 1e9]), 50_000); assert.ok(pump.counted! < 5_500 && pump.average! > pump.counted!, 'one giant quarter of a minute does nothing'); near(worthOf(way(flat(1e9)), 50_000).counted, 100_000); near(worthOf(way(flat(1e9)), 0).counted, 1e9);
  assert.deepEqual(slices({ history: [], tick: 5 }, 1000), Array(40).fill(null)); assert.deepEqual(slices({ history: [{ at: 0, sum: 0n }], tick: 5 }, 1000), Array(40).fill(5)); assert.equal(slices({ history: [{ at: 500, sum: 0n }], tick: 5 }, 1000)[0], null); assert.deepEqual(readHistory(PublicKey.default, Buffer.alloc(10)), []);
});

test('in a rush a trade pays what others pay, never more than the limit', async () => {
  const line = (fees: number[]) => ({ getRecentPrioritizationFees: async () => fees.map((prioritizationFee, slot) => ({ slot, prioritizationFee })) }) as unknown as Connection, pool = '11111111111111111111111111111111', real = Date.now; let now = real();
  Date.now = () => (now += 20_000); try {
    assert.equal(await priority(line([]), pool), 50_000); assert.equal(await priority(line([0, 0, 10]), pool), 50_000); assert.equal(await priority(line([100_000, 200_000, 300_000, 400_000]), pool), 400_000); assert.equal(await priority(line([9e9]), pool), 1_000_000);
    assert.equal(await priority({ getRecentPrioritizationFees: async () => { throw new Error('busy'); } } as unknown as Connection, pool), 50_000);
  } finally { Date.now = real; }
});
