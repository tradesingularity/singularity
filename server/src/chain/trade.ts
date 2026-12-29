import { PublicKey } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';
import { ACCOUNT_SIZE, AccountLayout } from '@solana/spl-token';
import { CENTER, CENTER_ID, buyable, loadCenter, sellable } from './center.ts';
import type { Center, Leg } from './center.ts';
import { DEFAULT_SLIPPAGE_BPS } from './config.ts';
import { baseUnits, checkRoute, key, lamportsToSol, lessSlippage, slippage } from './input.ts';
import { loadRoute, parentDecimals, pricesInSol, simulateHop } from './pool.ts';
import type { HopResult, LivePool } from './pool.ts';
import { COIN_ACCOUNT_SIZE, ataOf, budget, coinAccount, coinAccounts, needSol, networkFee, pack, priority, readTable, routerSwap, tripAccount } from './tx.ts';
import { ChainError } from './types.ts';
import type { Amount, CoinRef, Quote, Side } from './types.ts';

/** Runs the amount through all pools in the direction of the trade. Results are ordered from the center outwards. */
export function walk(pools: LivePool[], side: Side, amount: bigint): { out: bigint; hops: HopResult[] } {
  let carried = amount;
  const hops = (side === 'buy' ? pools : pools.toReversed()).map(pool => {
    const result = simulateHop(pool, side === 'buy', carried);
    carried = result.out;
    return result;
  });
  return { out: carried, hops: side === 'buy' ? hops : hops.reverse() };
}

/** All pool fees of the trade in SOL. A buy is counted from what goes in, a sell from what would have come out. */
export function feeLamports(side: Side, amount: bigint, out: bigint, hops: { kept: bigint; whole: bigint }[]): bigint {
  const kept = (value: bigint) => hops.reduce((rest, hop) => (rest * hop.kept) / hop.whole, value);
  const gross = (value: bigint) => hops.reduce((rest, hop) => (rest * hop.whole) / hop.kept, value);
  return side === 'buy' ? amount - kept(amount) : gross(out) - out;
}

export function poolPrices(pools: LivePool[], hops?: HopResult[], center?: number): number[] {
  return pricesInSol(pools.map((pool, i) => ({
    sqrtPriceX64: hops ? hops[i].sqrtPriceX64 : BigInt(pool.state.sqrtPriceX64.toString()), isA: pool.isA, decimals: pool.coin.decimals, parentDec: parentDecimals(pool.coin.parent),
  })), center);
}

/** Whether the way from SOL to this coin goes through $SNGL. */
export const viaCenter = (route: Pick<CoinRef, 'parent'>[]) => route[0]?.parent === CENTER_ID;

function quoteOf(pools: LivePool[], side: Side, amount: bigint, bps: bigint, center: Center | null): { quote: Quote; hops: HopResult[]; minOut: bigint; leg: Leg | null } {
  if (!center === viaCenter(pools.map(pool => pool.coin))) throw new ChainError('$SNGL could not be read right now. Try again.');
  const first = center && side === 'buy' ? center.buy(buyable(amount)) : null, way = walk(pools, side, first?.out ?? amount), { hops } = way, last = center && side === 'sell' ? center.sell(sellable(way.out)) : null, leg = first ?? last, out = last?.out ?? way.out;
  const before = poolPrices(pools, undefined, center?.price), after = poolPrices(pools, hops, leg?.price), minOut = lessSlippage(out, bps);
  return {
    hops, minOut, leg,
    quote: {
      out: out.toString(), minOut: minOut.toString(),
      perCoin: pools.map((pool, i) => ({ mint: pool.coin.mint, priceBefore: before[i], priceAfter: after[i] })),
      feeSol: lamportsToSol(feeLamports(side, first?.in ?? amount, out, hops) + (leg?.fee ?? 0n)),
    },
  };
}

const checkSide = (side: Side) => { if (side !== 'buy' && side !== 'sell') throw new ChainError('A trade is either buy or sell.'); };

/** What a trade would give, worked out from pools somebody has just read (loadRoute). It never changes them. */
export async function quote(o: { pools: LivePool[]; /** needed for coins that are paired with $SNGL */ center?: Center | null; side: Side; amount: Amount; slippageBps?: number }): Promise<Quote> {
  checkSide(o.side); return quoteOf(o.pools, o.side, baseUnits(o.amount), slippage(o.slippageBps ?? DEFAULT_SLIPPAGE_BPS), o.center ?? null).quote;
}

/** How much work the network may put into the way through these pools, with room for a price that moves meanwhile. Asking for too much costs almost nothing, too little stops the trade. */
export const wayUnits = (hops: { steps: number }[]) => hops.reduce((sum, hop) => sum + 95_000 + (hop.steps + 2) * 25_000, 0);
/** The way between SOL and $SNGL, with room. */
export const CENTER_UNITS = 200_000;
export const tradeUnits = (hops: { steps: number }[]) => Math.min(1_400_000, 90_000 + wayUnits(hops));

/** One transaction, signed only by the person's wallet. It either does the whole trade or nothing. */
export async function buildTrade(connection: Connection, o: { payer: string; route: CoinRef[]; side: Side; amount: Amount; slippageBps: number; /** the least the person was promised on the screen */ atLeast?: Amount }): Promise<Quote & { transaction: string; bytes: number; lastValidBlockHeight: number }> {
  checkSide(o.side);
  const route = checkRoute(o.route), amount = baseUnits(o.amount), bps = slippage(o.slippageBps), payer = key(o.payer, 'The wallet');
  const mints = [...(viaCenter(route) ? [CENTER] : []), ...route.map(coin => new PublicKey(coin.mint))], tableKeys = route.flatMap(coin => (coin.table ? [new PublicKey(coin.table)] : []));
  const [{ pools, extra }, { blockhash, lastValidBlockHeight }, rentNumber, coinRentNumber, price, center] = await Promise.all([
    loadRoute(connection, route, [payer, ...mints.map(mint => ataOf(mint, payer)), ...tableKeys]),
    connection.getLatestBlockhash('confirmed'),
    connection.getMinimumBalanceForRentExemption(ACCOUNT_SIZE),
    connection.getMinimumBalanceForRentExemption(COIN_ACCOUNT_SIZE),
    priority(connection, route[0]?.pool),
    viaCenter(route) ? loadCenter(connection) : null,
  ]);
  const buy = o.side === 'buy', rent = BigInt(rentNumber), holdings = extra.slice(1, 1 + mints.length).map((info, i) => coinAccount(info, mints[i])), tables = tableKeys.flatMap((table, i) => readTable(table, extra[1 + mints.length + i]));
  const now = quoteOf(pools, o.side, amount, bps, center), { hops, leg } = now, promised = o.atLeast === undefined ? null : baseUnits(o.atLeast);
  if (promised !== null && BigInt(now.quote.out) < promised) throw new ChainError('The price just moved. Look at the new one and press again.');
  const minOut = promised ?? now.minOut, quote = { ...now.quote, minOut: minOut.toString() };

  const outer = holdings.at(-1), held = outer ? AccountLayout.decode(outer.data).amount : 0n;
  if (!buy && held < amount) throw new ChainError(held ? "This wallet doesn't hold that much of this coin." : "This wallet doesn't hold this coin.");
  const units = Math.min(1_400_000, tradeUnits(hops) + (leg ? CENTER_UNITS : 0)), missing = BigInt(holdings.filter((info, i) => !info && (buy || i < holdings.length - 1)).length);
  needSol(BigInt(extra[0]?.lamports ?? 0), (buy ? amount : 0n) + rent + BigInt(coinRentNumber) * missing + networkFee(1, units, price), lamportsToSol);

  const sol = await tripAccount(payer, buy ? amount : 0n, rent);
  const between = coinAccounts(payer, mints.slice(0, -1).map((mint, i) => ({ mint, exists: !!holdings[i] })));
  const own = coinAccounts(payer, buy ? [{ mint: mints.at(-1)!, exists: !!outer }] : []);
  const router = (amountIn: bigint, least: bigint) => routerSwap({ owner: payer, hops: hops.map(hop => hop.hop), side: o.side, solAccount: sol.address, amountIn, minOut: least });
  // $SNGL first when buying, last when selling. The rest of a sale stays in the wallet's $SNGL account, so that one is not closed
  const middle = (lamports: bigint) => center!.swap({ side: o.side, owner: payer, sol: sol.address, coins: ataOf(CENTER, payer), units: buy ? leg!.out : leg!.in, lamports });
  const swaps = !leg ? [router(amount, minOut)] : buy ? [middle(amount), router(leg.out, minOut)] : [router(amount, leg.in), middle(minOut)];
  const packed = pack(payer, blockhash, [
    ...budget(units, price), ...sol.open, ...between.open, ...own.open,
    ...swaps, ...(leg && !buy ? [] : between.close), sol.close,
  ], tables);
  if (!packed) throw new ChainError('This trade does not fit into one transaction. Try a smaller amount.');
  return { ...quote, transaction: packed.base64, bytes: packed.bytes, lastValidBlockHeight };
}

