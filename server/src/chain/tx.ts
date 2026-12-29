import { createHash, randomBytes } from 'node:crypto';
import { AddressLookupTableAccount, AddressLookupTableProgram, ComputeBudgetProgram, Keypair, PublicKey, SystemProgram, TransactionInstruction, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import type { AccountInfo, Connection } from '@solana/web3.js';
import { ACCOUNT_SIZE, NATIVE_MINT, TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID, createAssociatedTokenAccountIdempotentInstruction, createCloseAccountInstruction, createInitializeAccount3Instruction, getAssociatedTokenAddressSync } from '@solana/spl-token';
import { CLMM_PROGRAM_ID } from '@raydium-io/raydium-sdk-v2';
import { CENTER } from './center.ts';
import { PRIORITY_MICROLAMPORTS } from './config.ts';
import type { Hop } from './pool.ts';
import { ChainError } from './types.ts';
import type { Side } from './types.ts';

export const MAX_BYTES = 1232;
export const MEMO_PROGRAM_ID = new PublicKey('MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr');
const ROUTER = createHash('sha256').update('global:swap_router_base_in').digest().subarray(0, 8);

const read = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: false });
const write = (pubkey: PublicKey) => ({ pubkey, isSigner: false, isWritable: true });

/** Every coin here is made with Solana's newer token program, which keeps the name inside the coin and takes a ticker of any length. Only wrapped SOL and $SNGL, which came from Raydium's launchpad, are the old kind. */
export const COIN_PROGRAM = TOKEN_2022_PROGRAM_ID;
export const programOf = (mint: PublicKey) => (mint.equals(NATIVE_MINT) || mint.equals(CENTER) ? TOKEN_PROGRAM_ID : COIN_PROGRAM);
export const ataOf = (mint: PublicKey, owner: PublicKey) => getAssociatedTokenAddressSync(mint, owner, true, programOf(mint));
/** Size in bytes of a wallet's account for one coin. */
export const COIN_ACCOUNT_SIZE = 170;

/** Anybody can send a little SOL to the address where a wallet's account for a coin will be. Then something is there, but it is not that account. */
export const coinAccount = (info: AccountInfo<Buffer> | null | undefined, mint?: PublicKey) => (info?.owner.equals(mint ? programOf(mint) : COIN_PROGRAM) ? info : null);

/** What others paid lately to be quick, in the pool everybody goes through. Asked at most every ten seconds. */
const MOST_MICROLAMPORTS = 1_000_000; let rush = { at: 0, price: PRIORITY_MICROLAMPORTS };
export async function priority(connection: Connection, pool: string | undefined): Promise<number> {
  if (!pool || Date.now() - rush.at < 10_000) return rush.price; rush.at = Date.now();
  const paid = (await connection.getRecentPrioritizationFees({ lockedWritableAccounts: [new PublicKey(pool)] }).catch(() => [])).map(x => x.prioritizationFee).filter(x => x > 0).sort((a, b) => a - b);
  rush.price = Math.min(MOST_MICROLAMPORTS, Math.max(PRIORITY_MICROLAMPORTS, paid[Math.floor(paid.length * 0.75)] ?? 0)); return rush.price;
}

export const budget = (units: number, price = PRIORITY_MICROLAMPORTS) => [
  ComputeBudgetProgram.setComputeUnitLimit({ units }),
  ComputeBudgetProgram.setComputeUnitPrice({ microLamports: price }),
];

/** What the network takes: 5000 lamports per signature plus the priority price. */
export const networkFee = (signatures: number, units: number, price = PRIORITY_MICROLAMPORTS) => BigInt(signatures * 5000 + Math.ceil((units * price) / 1_000_000));

/** A wrapped-SOL account that lives only inside one transaction, so SOL the person has wrapped already is never touched. */
export async function tripAccount(owner: PublicKey, lamports: bigint, rent: bigint) {
  const seed = randomBytes(4).toString('hex');
  const address = await PublicKey.createWithSeed(owner, seed, TOKEN_PROGRAM_ID);
  return {
    address,
    open: [
      SystemProgram.createAccountWithSeed({ fromPubkey: owner, basePubkey: owner, newAccountPubkey: address, seed, lamports: Number(lamports + rent), space: ACCOUNT_SIZE, programId: TOKEN_PROGRAM_ID }),
      createInitializeAccount3Instruction(address, NATIVE_MINT, owner),
    ],
    close: createCloseAccountInstruction(address, owner, owner),
  };
}

/** Token accounts for these coins: `open` makes the missing ones, `close` removes exactly those again. */
export function coinAccounts(owner: PublicKey, coins: { mint: PublicKey; exists: boolean }[]) {
  const missing = coins.filter(coin => !coin.exists);
  return {
    open: missing.map(coin => createAssociatedTokenAccountIdempotentInstruction(owner, ataOf(coin.mint, owner), owner, coin.mint, programOf(coin.mint))),
    close: missing.map(coin => createCloseAccountInstruction(ataOf(coin.mint, owner), owner, owner, [], programOf(coin.mint))),
  };
}

/** Raydium's own router: each pool gets exactly what the pool before it paid out. Hops run from the center outwards. */
export function routerSwap(o: { owner: PublicKey; hops: Hop[]; side: Side; solAccount: PublicKey; amountIn: bigint; minOut: bigint }): TransactionInstruction {
  const buy = o.side === 'buy', accountOf = (mint: PublicKey) => (mint.equals(NATIVE_MINT) ? o.solAccount : ataOf(mint, o.owner));
  const steps = (buy ? o.hops : o.hops.toReversed()).map(hop => ({
    hop, input: buy ? hop.parent : hop.coin, output: buy ? hop.coin : hop.parent,
    vaultIn: buy ? hop.vaultParent : hop.vaultCoin, vaultOut: buy ? hop.vaultCoin : hop.vaultParent,
  }));
  const amounts = Buffer.alloc(16);
  amounts.writeBigUInt64LE(o.amountIn, 0);
  amounts.writeBigUInt64LE(o.minOut, 8);
  return new TransactionInstruction({
    programId: CLMM_PROGRAM_ID,
    data: Buffer.concat([ROUTER, amounts]),
    keys: [
      { pubkey: o.owner, isSigner: true, isWritable: false }, write(accountOf(steps[0].input)), write(steps[0].input),
      read(TOKEN_PROGRAM_ID), read(TOKEN_2022_PROGRAM_ID), read(MEMO_PROGRAM_ID),
      ...steps.flatMap(step => [
        read(step.hop.config), write(step.hop.pool), write(accountOf(step.output)), write(step.vaultIn), write(step.vaultOut), read(step.output), write(step.hop.observation),
        ...step.hop.tickArrays.map(write),
      ]),
    ],
  });
}

export function readTable(address: PublicKey, info: AccountInfo<Buffer> | null): AddressLookupTableAccount[] {
  return info?.owner.equals(AddressLookupTableProgram.programId) ? [new AddressLookupTableAccount({ key: address, state: AddressLookupTableAccount.deserialize(info.data) })] : [];
}

export function localTable(address: PublicKey, addresses: PublicKey[]): AddressLookupTableAccount {
  return new AddressLookupTableAccount({ key: address, state: { deactivationSlot: (1n << 64n) - 1n, lastExtendedSlot: 0, lastExtendedSlotStartIndex: 0, addresses } });
}

/** null when it is too large to send. Nobody has signed it yet: Phantom wants its user to sign first, and cosign adds the rest. */
export function pack(payer: PublicKey, blockhash: string, instructions: TransactionInstruction[], tables: AddressLookupTableAccount[]): { base64: string; bytes: number } | null {
  try {
    const tx = new VersionedTransaction(new TransactionMessage({ payerKey: payer, recentBlockhash: blockhash, instructions }).compileToV0Message(tables));
    const raw = tx.serialize();
    return raw.length > MAX_BYTES ? null : { base64: Buffer.from(raw).toString('base64'), bytes: raw.length };
  } catch (error) {
    if (error instanceof RangeError) return null;
    throw error;
  }
}

/** A new account signs once for its own address. These keys are made for one launch, hold nothing and are worth nothing afterwards. */
export const keep = (pair: Keypair) => Buffer.from(pair.secretKey).toString('base64');
export function cosign(tx: VersionedTransaction, keys: string[]): VersionedTransaction {
  const signers = new Set(tx.message.staticAccountKeys.slice(0, tx.message.header.numRequiredSignatures).map(String));
  tx.sign(keys.map(k => Keypair.fromSecretKey(Buffer.from(k, 'base64'))).filter(pair => signers.has(pair.publicKey.toBase58())));
  return tx;
}

export function needSol(balance: bigint, needed: bigint, format: (lamports: bigint) => string) {
  if (balance === 0n) throw new ChainError('This wallet has no SOL.');
  if (balance < needed) throw new ChainError(`This wallet has ${format(balance)} SOL. This needs about ${format(needed)} SOL.`);
}
