import { AccountLayout } from '@solana/spl-token';
import { AddressLookupTableProgram, Connection, SYSVAR_CLOCK_PUBKEY, SystemProgram, type AccountInfo, type Commitment, type GetMultipleAccountsConfig, type PublicKey } from '@solana/web3.js';
import { CLMM_PROGRAM_ID, PersonalPositionLayout, PoolInfoLayout } from '@raydium-io/raydium-sdk-v2';
import { coinAccount } from '../chain/tx.ts';

type Info = AccountInfo<Buffer> | null;
/** Two Solana connections of different people told us different things. Then nothing is done. */
export class Disagree extends Error { override name = 'Disagree'; constructor() { super('The two Solana connections disagree, so nothing is done.'); } }

const POOL = PoolInfoLayout.span, POSITION = PersonalPositionLayout.span, FIXED = PoolInfoLayout.offsetOf('liquidity')!, TICK = PoolInfoLayout.offsetOf('tickCurrent')!, FEE = PoolInfoLayout.offsetOf('feeOn')!, EXTRA = PoolInfoLayout.offsetOf('dynamicFeeInfo')!, PLACE = PersonalPositionLayout.offsetOf('feeGrowthInsideLastX64A')!, PRICE = PoolInfoLayout.offsetOf('sqrtPriceX64')!, AMOUNT = AccountLayout.offsetOf('amount')!;
/** Two answers are rarely from the same moment, so prices may differ by 2%, what lies in a pool by 10% and the time by half a minute. How much money an account has may differ too, because anybody can send some at any moment. Then the smaller number counts. Everything else has to be the same. */
const STEPS = 200, SECONDS = 30, wide = (d: Buffer, at: number) => Number(d.readBigUInt64LE(at + 8)) * 2 ** 64 + Number(d.readBigUInt64LE(at)), near = (a: Buffer, b: Buffer, at: number, most: number) => { const [x, y] = [wide(a, at), wide(b, at)]; return x === y || Math.abs(x - y) <= Math.max(x, y) * most; };
/** An account with coins in it, of either coin program. */
const holds = (x: AccountInfo<Buffer>) => !!coinAccount(x) && (x.data.length === AccountLayout.span || x.data[AccountLayout.span] === 2), amount = (x: AccountInfo<Buffer>) => x.data.readBigUInt64LE(AMOUNT);
const smaller = (a: Info, b: Info): Info => (a && b && (holds(a) ? amount(b) < amount(a) : a.owner.equals(SystemProgram.programId) && b.lamports < a.lamports) ? b : a);
export function same(key: PublicKey, a: Info, b: Info): boolean {
  if (!a || !b) return a === b || (!a && !b); if (!a.owner.equals(b.owner) || a.data.length !== b.data.length) return false; const equal = (from: number, to: number) => a.data.subarray(from, to).equals(b.data.subarray(from, to));
  if (key.equals(SYSVAR_CLOCK_PUBKEY)) return Math.abs(Number(a.data.readBigInt64LE(32) - b.data.readBigInt64LE(32))) <= SECONDS;
  if (a.owner.equals(SystemProgram.programId) || a.owner.equals(AddressLookupTableProgram.programId)) return a.data.equals(b.data);
  if (holds(a) && holds(b)) return equal(0, AMOUNT) && equal(AMOUNT + 8, a.data.length);
  if (!a.owner.equals(CLMM_PROGRAM_ID)) return a.data.equals(b.data);
  if (a.data.length === POOL) return equal(0, FIXED) && equal(FEE, FEE + 1) && equal(EXTRA, EXTRA + 80) && Math.abs(a.data.readInt32LE(TICK) - b.data.readInt32LE(TICK)) <= STEPS && near(a.data, b.data, PRICE, 0.01) && near(a.data, b.data, FIXED, 0.1);
  if (a.data.length === POSITION) return equal(0, PLACE);
  return equal(0, 8); // price history and steps of a pool. Both change with every trade, and the history is compared in keeper.ts by what comes out of it
}

const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
/** One connection made of two. Whatever reads accounts through it only gets an answer that both gave. */
export class Twice extends Connection {
  private second: Connection;
  constructor(first: Connection, second: Connection) { super(first.rpcEndpoint, { commitment: 'confirmed' }); this.second = second; }
  override async getMultipleAccountsInfo(keys: PublicKey[], how?: Commitment | GetMultipleAccountsConfig): Promise<Info[]> {
    for (let i = 0; i < 4; i++) { const [a, b] = await Promise.all([super.getMultipleAccountsInfo(keys, how), this.second.getMultipleAccountsInfo(keys, how)]); if (keys.every((k, n) => same(k, a[n], b[n]))) return a.map((x, n) => smaller(x, b[n])); await nap(400); }
    throw new Disagree();
  }
  override async getAccountInfo(key: PublicKey): Promise<Info> { return (await this.getMultipleAccountsInfo([key], 'confirmed'))[0]; }
}
