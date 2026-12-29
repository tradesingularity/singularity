// What to trade so that a coin ends exactly where a test or the practice market wants it. Worked out from the pools as they are right now, never from old prices.
import type { Connection } from '@solana/web3.js';
import { loadRoute } from '../src/chain/pool.ts';
import { poolPrices, walk } from '../src/chain/trade.ts';
import type { CoinRef, Side } from '../src/chain/types.ts';

/** The trade that brings the last coin of this route to `cap` SOL, through all pools on the way. `has`: how many coins there are to sell. */
export async function level(c: Connection, route: CoinRef[], cap: number, has = 0n): Promise<{ side: Side; amount: bigint; now: number }> {
  const { pools } = await loadRoute(c, route, []), after = (side: Side, n: bigint) => poolPrices(pools, n ? walk(pools, side, n).hops : undefined).at(-1)! * 1e9, now = after('buy', 0n), side: Side = now < cap ? 'buy' : 'sell', enough = (n: bigint) => (side === 'buy' ? after(side, n) >= cap : after(side, n) <= cap);
  let low = 0n, high = side === 'buy' ? 1_000_000_000n : has; if (side === 'buy') while (!enough(high)) { low = high; high *= 2n; } else if (!has || !enough(has)) return { side, amount: has, now };
  for (let i = 0; i < 44 && high - low > 1000n; i++) { const mid = (low + high) / 2n; if (enough(mid)) high = mid; else low = mid; } return { side, amount: high, now };
}
/** Lamports that lift it to `cap` SOL. 0 when it is already there. */
export const aim = async (c: Connection, route: CoinRef[], cap: number) => { const l = await level(c, route, cap); return l.side === 'buy' ? l.amount : 0n; };
