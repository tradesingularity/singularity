import { createHash } from 'node:crypto';
import { AddressLookupTableProgram, ComputeBudgetProgram, PublicKey, SystemInstruction, SystemProgram } from '@solana/web3.js';
import type { TransactionInstruction } from '@solana/web3.js';
import { ASSOCIATED_TOKEN_PROGRAM_ID, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { CLMM_LOCK_PROGRAM_ID, CLMM_PROGRAM_ID } from '@raydium-io/raydium-sdk-v2';
import { AMM_CONFIG, KEEPER_START, SINGULARITY_WALLET } from '../chain/config.ts';
import { markerOf } from '../chain/crossing.ts';
import { tillOf } from '../chain/fees.ts';
import { MEMO_PROGRAM_ID, ataOf } from '../chain/tx.ts';

/** Whose wallet signs, and what it is about. */
export type Pass = { me: PublicKey; coin: PublicKey; /** the coins on the way from the center to its parent */ way: PublicKey[]; /** the wallet that launched the coin, as the lock on the chain names it */ human: PublicKey; /** only for a launch: the new coin and its sealed wallet */ child?: { mint: PublicKey; keeper: PublicKey } };
const is = (a: PublicKey | undefined, ...list: PublicKey[]) => !!a && list.some(b => a.equals(b)), name = (what: string) => createHash('sha256').update(what).digest('hex').slice(0, 16);
const ROUTER = name('global:swap_router_base_in'), POOL = name('global:create_customizable_pool'), POSITION = name('global:open_position_with_token22_nft'), HARVEST = Buffer.from([16, 72, 250, 198, 14, 162, 212, 19]).toString('hex'), LOCK = Buffer.from([188, 37, 179, 131, 82, 150, 84, 73]).toString('hex');
/** Writing the texts into a new coin, and giving up the right to it. */
const TEXTS = ['initialize_account', 'updating_field', 'update_the_authority'].map(x => name(`spl_token_metadata_interface:${x}`));

/**
 * The last look at everything a sealed wallet is about to sign, whoever built it and why. null when it is fine, otherwise the reason why it is not.
 * It knows nothing about plans. It only knows which steps exist and where money may go: to accounts of this wallet itself, to the wallet that launched the coin, to Singularity's address, and at a launch into the new coin.
 */
export async function refuse(steps: TransactionInstruction[], { me, coin, way, human, child }: Pass): Promise<string | null> {
  const till = await tillOf(me), marks = await Promise.all((['crossed', 'ended', 'earns'] as const).map(m => markerOf(me.toBase58(), m))), parent = way.at(-1) ?? NATIVE_MINT, mints = [coin, ...way, ...(child ? [child.mint] : [])], own = mints.map(m => ataOf(m, me)), wrapped: PublicKey[] = []; let started = 0;
  for (const step of steps) {
    const { programId, keys, data } = step, k = keys.map(x => x.pubkey), head = Buffer.from(data.subarray(0, 8)).toString('hex'), no = (why: string) => `${why} (${programId.toBase58().slice(0, 8)} ${head})`;
    if (is(programId, ComputeBudgetProgram.programId)) continue;
    if (is(programId, MEMO_PROGRAM_ID)) { if (k.length === 1 && is(k[0], me)) continue; return no('a note in the name of somebody else'); }
    if (is(programId, SystemProgram.programId)) {
      const kind = SystemInstruction.decodeInstructionType(step);
      if (kind === 'Transfer') { const { toPubkey, lamports } = SystemInstruction.decodeTransfer(step); if (is(toPubkey, till, ...marks) && lamports <= 5_000_000n) continue; if (child && is(toPubkey, child.keeper) && BigInt(lamports) === KEEPER_START && !started++) continue; return no('SOL to an address that is not on the list'); }
      if (kind === 'CreateWithSeed') { const c = SystemInstruction.decodeCreateWithSeed(step); if (!is(c.basePubkey, me) || !is(c.programId, TOKEN_PROGRAM_ID)) return no('a new account that is not its own'); wrapped.push(c.newAccountPubkey); continue; } // wrapped SOL that lives inside this one transaction
      if ((kind === 'AllocateWithSeed' || kind === 'AssignWithSeed') && is(k[0], till, ...marks)) continue;
      if (kind === 'Create' && child) { const c = SystemInstruction.decodeCreateAccount(step); if (is(c.newAccountPubkey, child.mint) && is(c.programId, TOKEN_2022_PROGRAM_ID)) continue; }
      return no('a step of the system program that it never needs');
    }
    if (is(programId, ASSOCIATED_TOKEN_PROGRAM_ID)) { if (data.length === 1 && data[0] === 1 && (is(k[2], me) ? is(k[3], ...mints) : is(k[2], human, SINGULARITY_WALLET) && is(k[3], parent))) continue; return no('an account for somebody else'); }
    if (is(programId, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID)) {
      // 12 pays an exact amount of an exact coin. The till pays everybody who has a part in the fees, the AI's own money only pays Singularity. Nothing else moves coins
      if (data[0] === 12) { const to = is(k[0], till) ? [human, SINGULARITY_WALLET, me] : is(k[0], ataOf(parent, me)) ? [SINGULARITY_WALLET] : []; if (is(k[1], parent) && is(k[2], ...to.map(x => ataOf(parent, x))) && is(k[3], me)) continue; return no('coins to an account that is not on the list'); }
      if (data[0] === 18) { if (is(k[0], till, ...wrapped) && is(new PublicKey(data.subarray(1, 33)), me)) continue; return no('an account that would belong to somebody else'); }
      if (data[0] === 9) { if (is(k[0], ...wrapped, ...own) && is(k[1], me) && is(k[2], me)) continue; return no('closing an account into another wallet'); }
      if (child && is(k[0], child.mint) && (data[0] === 39 || data[0] === 20 || (data[0] === 7 && is(k[1], ataOf(child.mint, me))) || (data[0] === 6 && data[1] === 0 && data[2] === 0) || TEXTS.includes(head))) continue;
      return no('a step of the token program that it never needs');
    }
    if (is(programId, CLMM_LOCK_PROGRAM_ID)) {
      if (head === HARVEST && is(k[1], me) && [[13, 14], [14, 13]].some(([a, b]) => is(k[a], till) && is(k[b], ataOf(coin, me)))) continue;
      if (head === LOCK && child && is(k[1], me) && is(k[2], me) && is(k[3], child.keeper)) continue; return no('fees or a lock for somebody else');
    }
    if (is(programId, CLMM_PROGRAM_ID)) {
      // a sale of what it holds of the parent coin, for SOL. Behind the settings of every pool on the way stands the pool, and then the account that gets the money
      if (head === ROUTER && is(k[0], me) && is(k[1], ataOf(parent, me))) { const gets = k.flatMap((x, i) => (is(x, AMM_CONFIG) ? [k[i + 2]] : [])); if (gets.length && is(gets.at(-1), ...wrapped) && gets.slice(0, -1).every(x => is(x, ...own))) continue; }
      if (child && is(k[0], me) && (head === POOL || (head === POSITION && is(k[1], me)))) continue; return no('a step of Raydium that it never needs');
    }
    if (child && is(programId, AddressLookupTableProgram.programId)) continue;
    return no('a program that is not on the list');
  }
  return null;
}
