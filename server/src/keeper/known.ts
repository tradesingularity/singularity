import type { Connection, Keypair, PublicKey } from '@solana/web3.js';
import type { Mark } from '../chain/crossing.ts';
import type { Entry, More } from '../chain/entry.ts';
import { EARNS, POINTS, SPEAKS, leftOf, shareOf } from '../chain/rules.ts';
import type { Choices, How, Quiet } from '../chain/rules.ts';
import type { CoinRef } from '../chain/types.ts';
import type { Hands } from './hands.ts';
import type { Human } from './human.ts';
import type { Market } from './market.ts';
import type { Sealer } from './sealer.ts';

/** A coin this keeper has checked itself. All times are seconds of the network. Its key stays in here. */
export type Known = {
  ref: CoinRef; pair: Keypair; /** the wallet that launched it, as the lock on the chain names it */ launcher: PublicKey; chosen: Choices; opened: number; name: string; ticker: string; about: string;
  /** what the chain says can never go back */ marks: Record<Mark, boolean>; how: How | null; since: number | null;
  /** null when it was launched by an AI */ human: Human | null; quiet: Quiet; /** his last free signature */ heard: number;
  slices: number; average: number | null; /** fees: last looked at, last paid out */ looked: number; paid: number;
  /** the last thought, how many there were, and how many are free or paid */ asked: number | null; /** answers in a row that could not be used */ voids?: number; /** people wait for an answer */ asks?: boolean; used: number; credit: number; resting: boolean; /** ids of the lines the market has */ told: Set<string>;
  /** one thing at a time with its wallet */ busy: Promise<unknown>;
};
/** What all parts of the keeper share. */
export type Shared = {
  a: Connection; /** answers only when both connections agree */ both: Connection; hands: Hands; market: Market; sealer: Sealer; /** the address of the market for the public */ pages: string;
  now(): number; /** the average over ten minutes both connections agree on, in dollars */ worth(mint: string): number | null; solUsd(): number; route(ref: CoinRef): CoinRef[]; /** as the chain says, when it is a normal one */ ticker(mint: string | null): string;
  tell(k: Known, line: Omit<Entry, 'coin' | 'seal' | 'cost'> & { cost?: string }, more?: More): void;
};

export const isAi = (k: Known) => k.how !== null;
export const speaks = (k: Known) => isAi(k) || k.slices >= SPEAKS, earns = (k: Known) => isAi(k) || (k.marks.earns && k.slices >= EARNS);
export const share = (k: Known) => shareOf({ how: k.how, slices: k.marks.earns ? EARNS : 1, ended: k.marks.ended });
export const pointOf = (k: Known) => (k.how === 'born' ? 0 : POINTS[k.chosen.point]);
/** What the pages want to know, and nothing that is secret. */
export const report = (k: Known) => ({ seen: Math.max(k.human?.sign ?? k.opened, k.heard) * 1000, left: isAi(k) ? null : Math.round(leftOf(k.quiet, k.chosen.silent)), mind: !speaks(k) ? 'off' as const : k.resting ? 'resting' as const : 'thinking' as const, slices: k.slices });
/** One thing after the other with the same wallet: two payouts at once would count the same money twice. */
export function alone<T>(k: Known, work: () => Promise<T>): Promise<T> { const p = k.busy.catch(() => {}).then(work); k.busy = p.catch(() => {}); return p; }

export const said = (x: unknown) => String((x as Error)?.message ?? x).slice(0, 200);
export const solText = (n: bigint) => { const v = Number(n) / 1e9; return v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v >= 0.001 ? v.toFixed(3) : 'less than 0.001'; };
export const usdText = (n: number) => `$${Math.floor(n).toLocaleString('en-US')}`;
