import { PublicKey, SystemProgram } from '@solana/web3.js';
import type { AddressLookupTableAccount, Connection, TransactionInstruction } from '@solana/web3.js';
import { ACCOUNT_SIZE, AccountLayout, TOKEN_2022_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createInitializeAccount3Instruction, createTransferCheckedInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { CLMM_LOCK_AUTH_ID, CLMM_LOCK_PROGRAM_ID, CLMM_PROGRAM_ID, ClmmInstrument, LockClPositionLayoutV2, PersonalPositionLayout, PositionUtils, getPdaLockClPositionIdV2, getPdaPersonalPositionAddress, getPdaProtocolPositionAddress } from '@raydium-io/raydium-sdk-v2';
import { DECIMALS, SINGULARITY_WALLET } from './config.ts';
import { memo } from './crossing.ts';
import { arrayStart, loadRoute, parentDecimals, parentKey, poolAddresses } from './pool.ts';
import type { LivePool } from './pool.ts';
import { split } from './rules.ts';
import type { Share } from './rules.ts';
import { poolPrices } from './trade.ts';
import { COIN_PROGRAM, ataOf, coinAccount, programOf, readTable } from './tx.ts';
import { ChainError } from './types.ts';
import type { CoinRef } from './types.ts';

export type Fees = { /** base units of the coin and of its parent. The pools take their fees in the parent only, so the first one is always 0 */ coin: bigint; parent: bigint; /** both together in lamports */ worth: bigint };

/** The fees that wait in a coin's pool. The route goes from the center to this coin. */
export function feesIn(pools: LivePool[], position: Buffer | undefined): Fees {
  const pool = pools.at(-1)!, { coin } = pool, tick = (at: number) => pool.arrays.get(arrayStart(at))?.value.ticks.find(t => t.tick === at), low = tick(coin.tickLower), high = tick(coin.tickUpper);
  if (!position || !low || !high) throw new ChainError('The fees of this coin could not be read.');
  const f = PositionUtils.GetPositionFees(pool.state, PersonalPositionLayout.decode(position), low, high), a = BigInt(f.tokenFeeAmountA.toString()), b = BigInt(f.tokenFeeAmountB.toString()), [own, parent] = pool.isA ? [a, b] : [b, a];
  return { coin: own, parent, worth: worthOf(poolPrices(pools), coin, own, parent) };
}
export const worthOf = (prices: number[], coin: CoinRef, own: bigint, parent: bigint) => BigInt(Math.floor(((Number(own) / 10 ** coin.decimals) * prices.at(-1)! + (Number(parent) / 10 ** parentDecimals(coin.parent)) * (prices.at(-2) ?? 1)) * 1e9));
export const positionOf = (coin: CoinRef) => getPdaPersonalPositionAddress(CLMM_PROGRAM_ID, new PublicKey(coin.position)).publicKey;
export async function pendingFees(connection: Connection, route: CoinRef[]): Promise<Fees> { const { pools, extra } = await loadRoute(connection, route, [positionOf(route.at(-1)!)]); return feesIn(pools, extra[0]?.data); }

/** Who launched it, as the lock on the chain remembers it. */
export async function launcherOf(connection: Connection, coin: CoinRef): Promise<PublicKey> {
  const info = await connection.getAccountInfo(getPdaLockClPositionIdV2(CLMM_LOCK_PROGRAM_ID, new PublicKey(coin.feeKey)).publicKey, 'confirmed');
  if (!info?.owner.equals(CLMM_LOCK_PROGRAM_ID)) throw new ChainError('The lock of this coin could not be read.'); return LockClPositionLayoutV2.decode(info.data).lockOwner;
}

// ------------------------------------------------------------------ splitting. Fees go from the pool into a till of their own, and from there to everybody at once. So the AI's own money and money that still waits to be split never lie in the same place
const TILL = 'fees to split';
export const tillOf = (keeper: PublicKey) => PublicKey.createWithSeed(keeper, TILL, COIN_PROGRAM);
/** Everything about the money of one sealed wallet, in one look. */
export type Purse = {
  /** lamports */ sol: bigint; /** the AI's own, in the parent coin */ mine: bigint; /** taken out of the pool, but not split yet */ till: bigint; waiting: Fees; pools: LivePool[]; prices: number[]; tables: AddressLookupTableAccount[];
  /** which accounts are there already */ has: { own: boolean; till: boolean; mine: boolean; human: boolean; house: boolean }; /** what somebody already sent to the place of the till */ tillSol: bigint;
};
export async function readPurse(connection: Connection, route: CoinRef[], keeper: PublicKey, human: PublicKey): Promise<Purse> {
  const coin = route.at(-1)!, parent = parentKey(coin), table = new PublicKey(coin.table!), keys = [positionOf(coin), keeper, ataOf(new PublicKey(coin.mint), keeper), await tillOf(keeper), ...[keeper, human, SINGULARITY_WALLET].map(who => ataOf(parent, who)), table];
  const { pools, extra: [position, wallet, own, till, mine, his, house, t] } = await loadRoute(connection, route, keys), held = (x: typeof own) => (coinAccount(x) ? AccountLayout.decode(x!.data).amount : 0n);
  return { sol: BigInt(wallet?.lamports ?? 0), mine: held(mine), till: held(till), waiting: feesIn(pools, position?.data), pools, prices: poolPrices(pools), tables: readTable(table, t), has: { own: !!coinAccount(own), till: !!coinAccount(till), mine: !!coinAccount(mine), human: !!coinAccount(his), house: !!coinAccount(house) }, tillSol: BigInt(till?.lamports ?? 0) };
}
/** Accounts that a payout with this share still has to open. */
export const missing = (p: Purse, share: Share) => [p.has.own, p.has.till, p.has.house, !share.ai || p.has.mine, !share.human || p.has.human].filter(x => !x).length;

/** Takes the fees out of the pool and gives everybody his part, in one transaction. Whatever came in after we looked stays in the till for the next time. The only addresses it ever pays: the wallet that launched the coin, and Singularity's. */
export async function payoutSteps(coin: CoinRef, keeper: PublicKey, human: PublicKey, share: Share, p: Purse, tillRent: number): Promise<{ steps: TransactionInstruction[]; parts: ReturnType<typeof split> }> {
  const mint = new PublicKey(coin.mint), parent = parentKey(coin), till = await tillOf(keeper), parts = split(p.till + p.waiting.parent, share), open = (m: PublicKey, who: PublicKey) => createAssociatedTokenAccountIdempotentInstruction(keeper, ataOf(m, who), who, m, programOf(m));
  const pay = (who: PublicKey, amount: bigint) => (amount ? [createTransferCheckedInstruction(till, parent, ataOf(parent, who), keeper, amount, DECIMALS, [], COIN_PROGRAM)] : []);
  return { parts, steps: [
    ...(p.has.own ? [] : [open(mint, keeper)]),
    ...(p.has.till ? [] : [
      ...(BigInt(tillRent) > p.tillSol ? [SystemProgram.transfer({ fromPubkey: keeper, toPubkey: till, lamports: BigInt(tillRent) - p.tillSol })] : []), SystemProgram.allocate({ accountPubkey: till, basePubkey: keeper, seed: TILL, space: ACCOUNT_SIZE, programId: COIN_PROGRAM }),
      SystemProgram.assign({ accountPubkey: till, basePubkey: keeper, seed: TILL, programId: COIN_PROGRAM }), createInitializeAccount3Instruction(till, parent, keeper, COIN_PROGRAM),
    ]),
    ...(p.has.house ? [] : [open(parent, SINGULARITY_WALLET)]), ...(share.ai && !p.has.mine ? [open(parent, keeper)] : []), ...(share.human ? [open(parent, human)] : []), // his can be closed at any moment, so this step is always there
    harvest(coin, keeper, till), ...pay(SINGULARITY_WALLET, parts.singularity), ...pay(keeper, parts.ai),
    // a wallet can ask that every payment to it comes with a note right before it
    ...(parts.human ? [memo(keeper, 'Singularity: fees'), ...pay(human, parts.human)] : []),
  ] };
}
function harvest(coin: CoinRef, keeper: PublicKey, till: PublicKey): TransactionInstruction {
  const mint = new PublicKey(coin.mint), at = poolAddresses(mint, parentKey(coin), coin), position = new PublicKey(coin.position), feeKey = new PublicKey(coin.feeKey), to = (m: PublicKey) => (m.equals(mint) ? ataOf(m, keeper) : till);
  return ClmmInstrument.harvestLockPositionInstructionV2({
    programId: CLMM_LOCK_PROGRAM_ID, auth: CLMM_LOCK_AUTH_ID, lockPositionId: getPdaLockClPositionIdV2(CLMM_LOCK_PROGRAM_ID, feeKey).publicKey, clmmProgram: CLMM_PROGRAM_ID, lockOwner: keeper, lockNftMint: feeKey, lockNftAccount: getAssociatedTokenAddressSync(feeKey, keeper, true),
    positionNftAccount: getAssociatedTokenAddressSync(position, CLMM_LOCK_AUTH_ID, true, TOKEN_2022_PROGRAM_ID), positionId: positionOf(coin), poolId: at.pool, protocolPosition: getPdaProtocolPositionAddress(CLMM_PROGRAM_ID, at.pool, coin.tickLower, coin.tickUpper).publicKey,
    vaultA: at.vaultA, vaultB: at.vaultB, tickArrayLower: at.arrayLower, tickArrayUpper: at.arrayUpper, userVaultA: to(at.mintA), userVaultB: to(at.mintB), mintA: at.mintA, mintB: at.mintB, rewardAccounts: [],
  });
}

/** The AI pays for its thinking: from its own money, to Singularity's address and to nobody else. */
export function costSteps(coin: CoinRef, keeper: PublicKey, amount: bigint, thoughts: number, hasHouse: boolean): TransactionInstruction[] {
  const parent = parentKey(coin), to = ataOf(parent, SINGULARITY_WALLET);
  return [memo(keeper, `Singularity: ${thoughts} thoughts of ${coin.mint} are paid.`), ...(hasHouse ? [] : [createAssociatedTokenAccountIdempotentInstruction(keeper, to, SINGULARITY_WALLET, parent, COIN_PROGRAM)]), createTransferCheckedInstruction(ataOf(parent, keeper), parent, to, keeper, amount, DECIMALS, [], COIN_PROGRAM)];
}
