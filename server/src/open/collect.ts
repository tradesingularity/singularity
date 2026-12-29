// While the AI part is not running, the wallet that launched a coin has its fee key itself. So all fees of the pool are its own, and it collects them with one signature.
// They come in what the coin is paired with: $SNGL, or SOL for the first coins.
import { PublicKey, type Connection } from '@solana/web3.js';
import { ACCOUNT_SIZE, TOKEN_2022_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { CLMM_LOCK_AUTH_ID, CLMM_LOCK_PROGRAM_ID, CLMM_PROGRAM_ID, ClmmInstrument, getPdaLockClPositionIdV2, getPdaProtocolPositionAddress } from '@raydium-io/raydium-sdk-v2';
import { CENTER, CENTER_ID } from '../chain/center.ts';
import { positionOf } from '../chain/fees.ts';
import { key } from '../chain/input.ts';
import { parentKey, poolAddresses } from '../chain/pool.ts';
import { ataOf, budget, pack, priority, programOf, tripAccount } from '../chain/tx.ts';
import { ChainError, type CoinRef } from '../chain/types.ts';

export async function buildCollect(c: Connection, coin: CoinRef, payer: string): Promise<{ transaction: string; lastValidBlockHeight: number }> {
  const center = coin.parent === CENTER_ID; if ((coin.parent && !center) || coin.keeper) throw new ChainError('The fees of this coin are paid out by its sealed wallet.');
  const owner = key(payer, 'The wallet'), mint = new PublicKey(coin.mint), at = poolAddresses(mint, parentKey(coin), coin), position = new PublicKey(coin.position), feeKey = new PublicKey(coin.feeKey), keyAccount = getAssociatedTokenAddressSync(feeKey, owner, true);
  const [has, { blockhash, lastValidBlockHeight }, rent, price] = await Promise.all([c.getAccountInfo(keyAccount, 'confirmed'), c.getLatestBlockhash('confirmed'), c.getMinimumBalanceForRentExemption(ACCOUNT_SIZE), priority(c, coin.pool)]); if (!has) throw new ChainError('Only the wallet with the fee key of this coin can collect its fees.');
  const sol = center ? null : await tripAccount(owner, 0n, BigInt(rent)), to = (m: PublicKey) => (m.equals(mint) || !sol ? ataOf(m, owner) : sol.address);
  const account = (m: PublicKey) => createAssociatedTokenAccountIdempotentInstruction(owner, ataOf(m, owner), owner, m, programOf(m));
  const take = ClmmInstrument.harvestLockPositionInstructionV2({
    programId: CLMM_LOCK_PROGRAM_ID, auth: CLMM_LOCK_AUTH_ID, lockPositionId: getPdaLockClPositionIdV2(CLMM_LOCK_PROGRAM_ID, feeKey).publicKey, clmmProgram: CLMM_PROGRAM_ID, lockOwner: owner, lockNftMint: feeKey, lockNftAccount: keyAccount,
    positionNftAccount: getAssociatedTokenAddressSync(position, CLMM_LOCK_AUTH_ID, true, TOKEN_2022_PROGRAM_ID), positionId: positionOf(coin), poolId: at.pool, protocolPosition: getPdaProtocolPositionAddress(CLMM_PROGRAM_ID, at.pool, coin.tickLower, coin.tickUpper).publicKey,
    vaultA: at.vaultA, vaultB: at.vaultB, tickArrayLower: at.arrayLower, tickArrayUpper: at.arrayUpper, userVaultA: to(at.mintA), userVaultB: to(at.mintB), mintA: at.mintA, mintB: at.mintB, rewardAccounts: [],
  });
  const tx = pack(owner, blockhash, [...budget(260_000, price), account(mint), ...(sol ? sol.open : [account(CENTER)]), take, ...(sol ? [sol.close] : [])], []); if (!tx) throw new ChainError('This does not fit into one transaction.');
  return { transaction: tx.base64, lastValidBlockHeight };
}
