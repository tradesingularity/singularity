import { PublicKey } from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import { NATIVE_MINT } from '@solana/spl-token';
import {
  CLMM_PROGRAM_ID, ClmmConfigLayout, LiquidityMathUtil, PoolInfoLayout, PoolUtil, SwapMathUtil, TickArrayBitmapUtil, TickArrayLayout, TickArrayUtil, TickUtil,
  getPdaObservationAccount, getPdaPoolId, getPdaPoolVaultId, getPdaTickArrayAddress, swapInternal,
} from '@raydium-io/raydium-sdk-v2';
import BN from 'bn.js';
import { AMM_CONFIG, DECIMALS, LAST_TICK, SUPPLY, TICK_SPACING, TRADE_FEE_RATE } from './config.ts';
import { ChainError } from './types.ts';
import type { CoinRef } from './types.ts';

export type PoolState = ReturnType<typeof PoolInfoLayout.decode>;
type Config = ReturnType<typeof ClmmConfigLayout.decode>;
type TickArray = { address: PublicKey; value: ReturnType<typeof TickArrayLayout.decode> };

/** The accounts a swap through one pool needs. */
export type Hop = { config: PublicKey; pool: PublicKey; coin: PublicKey; parent: PublicKey; vaultCoin: PublicKey; vaultParent: PublicKey; observation: PublicKey; tickArrays: PublicKey[] };

export const parentKey = (coin: Pick<CoinRef, 'parent'>) => (coin.parent ? new PublicKey(coin.parent) : NATIVE_MINT);
export const parentDecimals = (parent: string | null) => (parent ? DECIMALS : 9);

/** Raydium keeps the smaller mint as side A. This decides which way the price runs. */
export const coinIsA = (coin: PublicKey, parent: PublicKey) => Buffer.compare(coin.toBuffer(), parent.toBuffer()) < 0;

/** Every pool takes its fee in the parent only, never in the coin itself. So nobody is paid in coins that he would have to sell. Raydium counts: 1 = side A, 2 = side B. */
export const feeSide = (isA: boolean) => (isA ? 2 : 1);

const tickArrayOf = (pool: PublicKey, start: number) => getPdaTickArrayAddress(CLMM_PROGRAM_ID, pool, start).publicKey;
export const arrayStart = (tick: number) => TickArrayUtil.getTickArrayStartIndex(tick, TICK_SPACING);

export function poolAddresses(coin: PublicKey, parent: PublicKey, range: { tickLower: number; tickUpper: number }) {
  const [mintA, mintB] = coinIsA(coin, parent) ? [coin, parent] : [parent, coin];
  const pool = getPdaPoolId(CLMM_PROGRAM_ID, AMM_CONFIG, mintA, mintB).publicKey;
  const vault = (mint: PublicKey) => getPdaPoolVaultId(CLMM_PROGRAM_ID, pool, mint).publicKey;
  return {
    pool, mintA, mintB, vaultA: vault(mintA), vaultB: vault(mintB), vaultCoin: vault(coin), vaultParent: vault(parent),
    observation: getPdaObservationAccount(CLMM_PROGRAM_ID, pool).publicKey,
    arrayLower: tickArrayOf(pool, arrayStart(range.tickLower)), arrayUpper: tickArrayOf(pool, arrayStart(range.tickUpper)),
  };
}

/** Parent coins per whole coin. */
export function priceInParent(sqrtPriceX64: bigint, isA: boolean, decimals: number, parentDec: number): number {
  const root = Number(sqrtPriceX64) / 2 ** 64;
  return (isA ? root * root : 1 / (root * root)) * 10 ** (decimals - parentDec);
}

/** The range of the locked position. One end is the start price, the other end is as far as Raydium goes. */
export function startRange(priceInParentCoin: number, isA: boolean, decimals: number, parentDec: number) {
  const raw = priceInParentCoin * 10 ** (parentDec - decimals);
  const tick = Math.round((Math.log(isA ? raw : 1 / raw) / Math.log(1.0001)) / TICK_SPACING) * TICK_SPACING;
  if (!Number.isFinite(tick) || Math.abs(tick) > LAST_TICK - 60 * TICK_SPACING) throw new ChainError("The parent coin's price is too extreme to launch into its orbit.");
  return rangeFrom(tick, isA);
}
export function rangeFrom(tick: number, isA: boolean) {
  const range = isA ? { tickLower: tick, tickUpper: LAST_TICK } : { tickLower: -LAST_TICK, tickUpper: tick };
  return { ...range, startTick: tick, sqrtPriceX64: BigInt(TickUtil.getSqrtPriceAtTick(tick).toString()) };
}

/** What the first buyer gets from a pool that holds the whole supply and has no trade yet. Same rounding as the program. */
export function firstBuyOut(range: ReturnType<typeof startRange>, isA: boolean, amountIn: bigint): { out: bigint; sqrtPriceX64: bigint } {
  const start = new BN(range.sqrtPriceX64.toString());
  const far = TickUtil.getSqrtPriceAtTick(isA ? range.tickUpper : range.tickLower);
  const supply = new BN(SUPPLY.toString());
  const liquidity = isA ? LiquidityMathUtil.getLiquidityFromAmountA(start, far, supply) : LiquidityMathUtil.getLiquidityFromAmountB(far, start, supply);
  const step = SwapMathUtil.computeSwap(start, far, liquidity, new BN(amountIn.toString()), TRADE_FEE_RATE, true, !isA, true);
  return { out: BigInt(step.amountOut.toString()), sqrtPriceX64: BigInt(step.sqrtPriceNextX64.toString()) };
}

/** How much liquidity the whole supply gives in its range. */
export function wholeSupply(coin: PublicKey, parent: PublicKey, range: { tickLower: number; tickUpper: number }): bigint {
  const low = TickUtil.getSqrtPriceAtTick(range.tickLower), high = TickUtil.getSqrtPriceAtTick(range.tickUpper), supply = new BN(SUPPLY.toString());
  return BigInt((coinIsA(coin, parent) ? LiquidityMathUtil.getLiquidityFromAmountA(low, high, supply) : LiquidityMathUtil.getLiquidityFromAmountB(low, high, supply)).toString());
}

const EXTENSION = { poolId: PublicKey.default, positiveTickArrayBitmap: Buffer.alloc(896), negativeTickArrayBitmap: Buffer.alloc(896) };
/** Enough for any normal trade. More would not fit into one transaction. */
const ARRAYS_AHEAD = 4;

export type LivePool = { coin: CoinRef; address: PublicKey; state: PoolState; config: Config; isA: boolean; arrays: Map<number, TickArray> };

function startsAhead(pool: PoolState, zeroForOne: boolean): number[] {
  return TickArrayBitmapUtil.findTickArrayStartIndex({
    tickSpacing: pool.tickSpacing, poolBitmap: pool.tickArrayBitmap, tickArrayBitmap: EXTENSION,
    findInfo: { type: zeroForOne ? 'zeroForOne' : 'oneForZero', count: ARRAYS_AHEAD, tickArrayCurrent: pool.tickCurrent },
  });
}

/** Reads every pool of the route, plus any other accounts, in one request. Only pools where others added liquidity need a second one. */
export async function loadRoute(connection: Connection, route: CoinRef[], extra: PublicKey[]): Promise<{ pools: LivePool[]; extra: (AccountInfo<Buffer> | null)[] }> {
  const own = route.map(coin => {
    const pool = new PublicKey(coin.pool);
    return [coin.tickLower, coin.tickUpper].map(tick => ({ start: arrayStart(tick), address: tickArrayOf(pool, arrayStart(tick)) }));
  });
  const infos = await connection.getMultipleAccountsInfo([AMM_CONFIG, ...route.map(coin => new PublicKey(coin.pool)), ...own.flat().map(array => array.address), ...extra], 'confirmed');
  if (!infos[0]) throw new ChainError('Raydium could not be read right now. Try again.');
  const config = ClmmConfigLayout.decode(infos[0].data);
  const pools = route.map((coin, i): LivePool => {
    const info = infos[1 + i];
    if (!info || !info.owner.equals(CLMM_PROGRAM_ID)) throw new ChainError('This coin has no pool yet.');
    const state = PoolInfoLayout.decode(info.data), mint = new PublicKey(coin.mint), isA = state.mintA.equals(mint);
    if (!(isA ? state.mintB : state.mintA).equals(parentKey(coin)) || (!isA && !state.mintB.equals(mint)) || !state.configId.equals(AMM_CONFIG)) throw new ChainError('The pool does not belong to this coin.');
    const arrays = new Map<number, TickArray>();
    own[i].forEach((array, j) => { const data = infos[1 + route.length + i * 2 + j]?.data; if (data) arrays.set(array.start, { address: array.address, value: TickArrayLayout.decode(data) }); });
    return { coin, address: new PublicKey(coin.pool), state, config, isA, arrays };
  });
  const missing = pools.flatMap(pool => [...new Set([...startsAhead(pool.state, true), ...startsAhead(pool.state, false)])].filter(start => !pool.arrays.has(start)).map(start => ({ pool, start, address: tickArrayOf(pool.address, start) })));
  if (missing.length) {
    const more = await connection.getMultipleAccountsInfo(missing.map(item => item.address), 'confirmed');
    missing.forEach((item, i) => { const data = more[i]?.data; if (data) item.pool.arrays.set(item.start, { address: item.address, value: TickArrayLayout.decode(data) }); });
  }
  return { pools, extra: infos.slice(1 + route.length * 3) };
}

/** Center first: the price of every coin of a route in SOL. */
export function pricesInSol(steps: { sqrtPriceX64: bigint; isA: boolean; decimals: number; parentDec: number }[], /** what the first parent costs, when it is not SOL itself */ sol = 1): number[] {
  return steps.map(step => (sol *= priceInParent(step.sqrtPriceX64, step.isA, step.decimals, step.parentDec)));
}

export type HopResult = { in: bigint; out: bigint; fee: bigint; /** what was left of how much after the fee, in the coin the fee was taken in */ kept: bigint; whole: bigint; sqrtPriceX64: bigint; /** price steps on the way where somebody put something in. Each makes the trade more work for the network */ steps: number; hop: Hop };

/** One swap through one pool, with the program's own arithmetic from Raydium's SDK. */
export function simulateHop(pool: LivePool, buy: boolean, amountIn: bigint, now = Math.floor(Date.now() / 1000)): HopResult {
  const zeroForOne = buy !== pool.isA, { state, address } = pool;
  const ahead = startsAhead(state, zeroForOne).map(start => pool.arrays.get(start)).filter(array => !!array);
  const result = swapInternal({
    programId: CLMM_PROGRAM_ID, poolId: address, poolInfo: state, tickArrays: ahead, configInfo: pool.config, tickarrayBitmapExtension: EXTENSION,
    amountSpecified: new BN(amountIn.toString()), sqrtPriceLimitX64: new BN(0), zeroForOne, isBaseInput: true, blockTimestamp: now, includeExtraTickArrays: false,
  });
  if (!result.allTrade) throw new ChainError('This trade is too large for the pool.');
  const out = BigInt(result.amountCalculated.toString()), end = TickUtil.getTickAtSqrtPrice(result.sqrtPriceX64), low = Math.min(end, state.tickCurrent), high = Math.max(end, state.tickCurrent);
  const steps = ahead.reduce((n, array) => n + array.value.ticks.filter(t => !t.liquidityGross.isZero() && t.tick >= low && t.tick <= high).length, 0);
  if (out === 0n) throw new ChainError('This amount is too small to trade.');
  // The position's own two arrays always go along: they cost two bytes and cover a price that moves before the trade lands.
  const fee = BigInt(result.feeAmount.toString()), onInput = PoolUtil.isFeeOnInput(state.feeOn, zeroForOne), whole = onInput ? amountIn : out + fee;
  const crossed = new Set(result.accounts.map(account => account.toBase58()));
  const own = [arrayStart(pool.coin.tickLower), arrayStart(pool.coin.tickUpper)];
  const spare = ahead.findIndex(array => !crossed.has(array.address.toBase58()));
  const starts = [...pool.arrays.keys()].filter(start => own.includes(start) || crossed.has(pool.arrays.get(start)!.address.toBase58()) || start === ahead[spare]?.value.startTickIndex);
  starts.sort((a, b) => (zeroForOne ? b - a : a - b));
  return {
    in: amountIn, out, fee, kept: whole - fee, whole, sqrtPriceX64: BigInt(result.sqrtPriceX64.toString()), steps,
    hop: {
      config: state.configId, pool: address, coin: new PublicKey(pool.coin.mint), parent: parentKey(pool.coin),
      vaultCoin: pool.isA ? state.vaultA : state.vaultB, vaultParent: pool.isA ? state.vaultB : state.vaultA, observation: state.observationId,
      tickArrays: starts.map(start => pool.arrays.get(start)!.address),
    },
  };
}
