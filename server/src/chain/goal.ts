import { PublicKey, SYSVAR_CLOCK_PUBKEY } from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import { NATIVE_MINT } from '@solana/spl-token';
import { CLMM_PROGRAM_ID, PoolInfoLayout, getPdaObservationAccount } from '@raydium-io/raydium-sdk-v2';
import { DECIMALS, SUPPLY } from './config.ts';
import { coinIsA, parentDecimals, parentKey } from './pool.ts';
import { MINUTES } from './rules.ts';
import type { CoinRef } from './types.ts';

/** Raydium's biggest pool of SOL and USDC. It says what SOL costs in dollars. */
export const SOL_POOL = new PublicKey('3ucNos4NbumPLZNWztqGHNFFgkHeRMBQAVemeeomsUxv');
const USDC = new PublicKey('EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v'), SECONDS = MINUTES * 60, SLICES = 40, PER_REQUEST = 48;
/** No moment counts for more than this many times the coin's takeover point. Otherwise a giant buy that is sold again a moment later could lift the whole average. */
const MOST = 2;

/** The price history that Raydium keeps for every pool: when, and the sum of price steps times seconds until then. */
type Pool = { address: PublicKey; history: { at: number; sum: bigint }[]; tick: number };
/** 8 bytes of name, "started", epoch, index and the pool's address, then a ring of 100 entries of 44 bytes. A new one is written at most every 15 seconds, and only when the price moves. */
const RING = 51, ENTRY = 44, ENTRIES = 100;
export function readHistory(pool: PublicKey, data: Buffer): Pool['history'] {
  if (data.length < RING + ENTRY * ENTRIES || !data[8] || !pool.equals(new PublicKey(data.subarray(19, 51)))) return [];
  const newest = data.readUInt16LE(17), at = (i: number) => RING + ENTRY * ((newest + 1 + i) % ENTRIES);
  return Array.from({ length: ENTRIES }, (_, i) => ({ at: data.readUInt32LE(at(i)), sum: data.readBigInt64LE(at(i) + 4) })).filter(x => x.at > 0);
}

/** The average price step in each slice of the last ten minutes, oldest first. null where the pool had no history yet. */
export function slices({ history, tick }: Pick<Pool, 'history' | 'tick'>, now: number): (number | null)[] {
  const last = history.at(-1), size = SECONDS / SLICES, from = now - SECONDS;
  /** Between two entries the price stood still, after the last one it is what it is now. Counted from the last entry, because the sums themselves are too long for a number. */
  const sum = (t: number) => {
    if (!last) return 0; if (t >= last.at) return tick * (t - last.at);
    const i = history.findIndex(x => x.at > t), a = history[i - 1], b = history[i], before = Number(a.sum - last.sum);
    return before + (Number(b.sum - a.sum) * (t - a.at)) / (b.at - a.at);
  };
  return Array.from({ length: SLICES }, (_, i) => { const a = from + i * size; return !last || a < history[0].at ? null : (sum(a + size) - sum(a)) / size; });
}

/** What a coin was worth in dollars. Both are null without ten minutes of history. `counted` is the same with no moment above twice its takeover point, and only this one decides. */
export type Worth = { average: number | null; counted: number | null };
const NONE: Worth = { average: null, counted: null };

/** Every price is a step, so the average of steps is the average of what it multiplies to. One long pump therefore counts for less than it would in a plain average, never for more. `point`: the takeover point in dollars, 0 where there is none. */
export function worthOf(way: { slices: (number | null)[]; isA: boolean; decimals: number; parentDec: number }[], point: number): Worth {
  const step = Math.log(1.0001), whole = Number(SUPPLY) / 10 ** DECIMALS, most = point ? Math.log(point * MOST) : Infinity, all: number[] = [];
  for (let i = 0; i < SLICES; i++) {
    let log = Math.log(whole); for (const p of way) { const t = p.slices[i]; if (t === null) return NONE; log += (p.isA ? t : -t) * step + (p.decimals - p.parentDec) * Math.LN10; }
    all.push(log);
  }
  const mean = (list: number[]) => Math.exp(list.reduce((a, b) => a + b, 0) / list.length); return { average: mean(all), counted: mean(all.map(x => Math.min(x, most))) };
}

const poolOf = (address: PublicKey, pool: AccountInfo<Buffer> | null, observation: AccountInfo<Buffer> | null): Pool | null =>
  (pool?.owner.equals(CLMM_PROGRAM_ID) && observation?.owner.equals(CLMM_PROGRAM_ID) ? { address, tick: PoolInfoLayout.decode(pool.data).tickCurrent, history: readHistory(address, observation.data) } : null);

/** What every coin was worth over the last ten minutes, from Raydium's own price history. Needs all parents in the list. `pointOf`: the takeover point of a coin in dollars. The time is the network's, not this computer's. */
export async function readWorth(connection: Connection, coins: CoinRef[], pointOf: (mint: string) => number): Promise<{ now: number; solUsd: number; worth: Map<string, Worth> }> {
  const keys = [SOL_POOL, ...coins.map(coin => new PublicKey(coin.pool))], pools = new Map<string, Pool | null>(); let now = 0, solUsd = 0;
  for (let i = 0; i < keys.length; i += PER_REQUEST) {
    const part = keys.slice(i, i + PER_REQUEST), [clock, ...infos] = await connection.getMultipleAccountsInfo([SYSVAR_CLOCK_PUBKEY, ...part.flatMap(pool => [pool, getPdaObservationAccount(CLMM_PROGRAM_ID, pool).publicKey])], 'confirmed');
    if (!clock) throw new Error('The network did not say what time it is.'); now ||= Number(clock.data.readBigInt64LE(32));
    part.forEach((pool, k) => pools.set(pool.toBase58(), poolOf(pool, infos[k * 2], infos[k * 2 + 1])));
    if (!i) { const p = infos[0]; if (!p) throw new Error('The price of SOL could not be read.'); const state = PoolInfoLayout.decode(p.data); if (!state.mintA.equals(NATIVE_MINT) || !state.mintB.equals(USDC)) throw new Error('That is not the pool of SOL and USDC.'); solUsd = 1.0001 ** state.tickCurrent * 1000; }
  }
  const byMint = new Map(coins.map(coin => [coin.mint, coin])), cut = new Map([...pools].map(([pool, p]) => [pool, p && slices(p, now)])), dollars = { slices: cut.get(SOL_POOL.toBase58()) ?? [], isA: true, decimals: 9, parentDec: 6 };
  return { now, solUsd, worth: new Map(coins.map(coin => {
    const way = [dollars]; for (let at: CoinRef | undefined = coin; ; at = byMint.get(at.parent)) { const s = at && cut.get(at.pool); if (!at || !s || way.length > coins.length) return [coin.mint, NONE]; way.push({ slices: s, isA: coinIsA(new PublicKey(at.mint), parentKey(at)), decimals: at.decimals, parentDec: parentDecimals(at.parent) }); if (!at.parent) break; }
    return [coin.mint, dollars.slices.length ? worthOf(way, pointOf(coin.mint)) : NONE];
  })) };
}
