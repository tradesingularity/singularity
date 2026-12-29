import { PublicKey } from '@solana/web3.js';
import { CENTER_ID } from './center.ts';
import { MAX_POOLS, MAX_TICKER } from './config.ts';
import { unfit } from './names.ts';
import { DEFAULTS, MOST_MISSION, POINTS, SILENT } from './rules.ts';
import type { Choices, Point } from './rules.ts';
import { ChainError } from './types.ts';
import type { Amount, CoinRef } from './types.ts';

const U64_MAX = (1n << 64n) - 1n;

export function key(value: unknown, what: string): PublicKey {
  try {
    if (value instanceof PublicKey) return value;
    if (typeof value === 'string') return new PublicKey(value);
  } catch {}
  throw new ChainError(`${what} is not a valid address.`);
}

/** Whole base units, more than zero. */
export function baseUnits(value: Amount): bigint {
  const whole = typeof value === 'number' ? Number.isSafeInteger(value) : typeof value === 'bigint' || (typeof value === 'string' && /^\d{1,20}$/.test(value));
  if (!whole) throw new ChainError('The amount must be a whole number.');
  const amount = BigInt(value);
  if (amount <= 0n) throw new ChainError('The amount must be more than zero.');
  if (amount > U64_MAX) throw new ChainError('The amount is too large.');
  return amount;
}

/** "0.5" SOL to lamports. Zero is fine. A number is only taken when it is whole, because 0.1 is not exact as a number. */
export function solToLamports(value: string | number): bigint {
  const text = typeof value === 'number' && Number.isSafeInteger(value) ? String(value) : value;
  const parts = typeof text === 'string' ? /^(\d{1,10})(?:\.(\d{1,9}))?$/.exec(text) : null;
  if (!parts) throw new ChainError('Write the SOL amount as text, like "0.5", with up to 9 decimals.');
  return BigInt(parts[1]) * 1_000_000_000n + BigInt((parts[2] ?? '').padEnd(9, '0'));
}

export function lamportsToSol(lamports: bigint): string {
  const text = lamports.toString().padStart(10, '0');
  return `${text.slice(0, -9)}.${text.slice(-9)}`.replace(/\.?0+$/, '');
}

export function slippage(bps: number): bigint {
  if (!Number.isInteger(bps) || bps < 0 || bps >= 10_000) throw new ChainError('Slippage must be a whole number from 0 to 9999 (100 = 1%).');
  return BigInt(bps);
}

export const lessSlippage = (out: bigint, bps: bigint) => (out * (10_000n - bps)) / 10_000n;

export function label(value: unknown, what: string, maxBytes: number): string {
  if (typeof value !== 'string' || !value.trim()) throw new ChainError(`${what} is missing.`);
  const text = value.trim();
  if (/[\p{Cc}\p{Cf}\p{Co}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0]/u.test(text) || !text.isWellFormed()) throw new ChainError(`${what} has characters that don't work.`);
  if (Buffer.byteLength(text) > maxBytes) throw new ChainError(`${what} is too long. It can have ${maxBytes} bytes at most.`);
  return text;
}

/** Name, ticker and description of a new coin. The same rules for people and for an AI that launches one. */
export function coinText(o: { name?: unknown; ticker?: unknown; about?: unknown }): { name: string; ticker: string; about: string } {
  const ticker = label(o.ticker, 'The ticker', MAX_TICKER); if (!/^[A-Z0-9]+$/.test(ticker)) throw new ChainError('The ticker can only have the letters A to Z and numbers.');
  return { name: label(o.name, 'The name', 32), ticker, about: o.about === undefined || o.about === '' ? '' : label(o.about, 'The text about it', 400) };
}

/** What the human chooses at the launch: when the AI takes over, one sentence for it, and how long it may be quiet. */
export function choicesOf(o: { point?: unknown; mission?: unknown; silent?: unknown }): Choices {
  const none = (v: unknown) => v === undefined || v === null || v === '', point = none(o.point) ? DEFAULTS.point : o.point, silent = none(o.silent) ? DEFAULTS.silent : SILENT.find(h => String(h) === String(o.silent)), mission = none(o.mission) ? '' : label(o.mission, 'The mission', MOST_MISSION * 2);
  if (typeof point !== 'string' || !Object.hasOwn(POINTS, point)) throw new ChainError('Choose when the AI takes over: on day one, early, or at graduation.'); if (!silent) throw new ChainError('Choose 24 or 72 hours for silence.');
  if ([...mission].length > MOST_MISSION) throw new ChainError(`The mission can have ${MOST_MISSION} letters at most.`); const why = unfit(mission); if (why) throw new ChainError(`The mission has ${why} in it. Write it without that.`);
  return { point: point as Point, mission, silent };
}

/** A route goes from the coin paired with SOL outwards. Every coin's parent is the coin before it. */
export function checkRoute(route: CoinRef[], maxPools = MAX_POOLS): CoinRef[] {
  if (!Array.isArray(route) || !route.length) throw new ChainError('There is no coin to trade.');
  if (route.length > maxPools) throw new ChainError(`This coin is too far from the center. ${maxPools} pools is the limit.`);
  route.forEach((coin, i) => {
    key(coin.mint, 'The coin');
    key(coin.pool, 'The pool');
    if (coin.parent !== (i ? route[i - 1].mint : null) && !(i === 0 && coin.parent === CENTER_ID)) throw new ChainError('The coins on the way do not follow each other.');
  });
  return route;
}
