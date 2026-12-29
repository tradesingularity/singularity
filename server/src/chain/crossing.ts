import { PublicKey, SystemProgram, TransactionInstruction } from '@solana/web3.js';
import type { ConfirmedSignatureInfo, Connection, VersionedTransactionResponse } from '@solana/web3.js';
import { HOW } from './rules.ts';
import type { How } from './rules.ts';
import { ANY } from './read.ts';
import { MEMO_PROGRAM_ID } from './tx.ts';

/** The three things about a coin that can only happen once and never go back. */
export type Mark = 'crossed' | 'ended' | 'earns';
export type Ways = Exclude<How, 'born'>;
/** What the network keeps forever when a coin goes to its AI. The transaction with this text, signed by the coin's sealed wallet, is the proof, and its time is the exact second. */
export const crossingText = (mint: string, how: Ways) => `Singularity: human control of ${mint} has ended. ${HOW[how]}.`;
const START = (mint: string) => `Singularity: human control of ${mint} has ended. `;
export const endedText = (mint: string) => `Singularity: the human's share of ${mint} has ended.`, earnsText = (mint: string) => `Singularity: the AI of ${mint} earns from now on.`;
/**
 * The same transaction also hands one empty address over to Solana's memo program, for good. Only the sealed wallet can do that, and only once.
 * So a keeper that starts from nothing sees with one look what happened, even when the network has long forgotten its old transactions, and a second time is refused by Solana itself.
 * A takeover by Betrayal or Silence leaves two marks, because the human's share ends with it.
 */
const SEED: Record<Mark, string> = { crossed: 'human control has ended', ended: "the human's share has ended", earns: 'the AI earns' }, MARKS = Object.keys(SEED) as Mark[];
export const sameMarks = (a: Record<Mark, boolean>, b: Record<Mark, boolean>) => MARKS.every(m => a[m] === b[m]);
export const markerOf = (keeper: string, mark: Mark) => PublicKey.createWithSeed(new PublicKey(keeper), SEED[mark], MEMO_PROGRAM_ID);

export const memo = (keeper: PublicKey, text: string) => new TransactionInstruction({ programId: MEMO_PROGRAM_ID, keys: [{ pubkey: keeper, isSigner: true, isWritable: false }], data: Buffer.from(text) });
async function markSteps(keeper: PublicKey, mark: Mark, rent: number): Promise<TransactionInstruction[]> {
  const marker = await markerOf(keeper.toBase58(), mark), seed = SEED[mark];
  // the second step is the one that fails when it happened before
  return [SystemProgram.transfer({ fromPubkey: keeper, toPubkey: marker, lamports: rent }), SystemProgram.allocate({ accountPubkey: marker, basePubkey: keeper, seed, space: 0, programId: MEMO_PROGRAM_ID }), SystemProgram.assign({ accountPubkey: marker, basePubkey: keeper, seed, programId: MEMO_PROGRAM_ID })];
}
export const crossingSteps = async (mint: string, how: Ways, keeper: PublicKey, rent: number) => [memo(keeper, crossingText(mint, how)), ...await markSteps(keeper, 'crossed', rent), ...(how === 'betrayal' || how === 'silence' ? await markSteps(keeper, 'ended', rent) : [])];
export const endedSteps = async (mint: string, keeper: PublicKey, rent: number) => [memo(keeper, endedText(mint)), ...await markSteps(keeper, 'ended', rent)];
export const earnsSteps = async (mint: string, keeper: PublicKey, rent: number) => [memo(keeper, earnsText(mint)), ...await markSteps(keeper, 'earns', rent)];

/** For each of these sealed wallets: what already happened to its coin. */
export async function readMarks(connection: Connection, keepers: string[]): Promise<Record<Mark, boolean>[]> {
  const keys = (await Promise.all(keepers.map(k => Promise.all(MARKS.map(m => markerOf(k, m)))))).flat(), there: boolean[] = [];
  for (let i = 0; i < keys.length; i += 100) there.push(...(await connection.getMultipleAccountsInfo(keys.slice(i, i + 100), 'confirmed')).map(info => !!info?.owner.equals(MEMO_PROGRAM_ID)));
  return keepers.map((_, i) => Object.fromEntries(MARKS.map((m, n) => [m, there[i * MARKS.length + n]])) as Record<Mark, boolean>);
}

/** What a transaction says about this coin, when it worked and the sealed wallet really signed it. */
function says(tx: VersionedTransactionResponse | null, keeper: string): string[] {
  if (!tx?.meta || tx.meta.err) return []; const { message } = tx.transaction, keys = message.staticAccountKeys.map(String); if (!keys.slice(0, message.header.numRequiredSignatures).includes(keeper)) return [];
  return message.compiledInstructions.filter(ix => keys[ix.programIdIndex] === MEMO_PROGRAM_ID.toBase58() && ix.accountKeyIndexes.some(i => keys[i] === keeper)).map(ix => Buffer.from(ix.data).toString());
}
/** In which way this transaction took over this coin. null when it is not a takeover of it. */
export const crossingIn = (tx: VersionedTransactionResponse | null, mint: string, keeper: string): Ways | null => (Object.keys(HOW) as How[]).find((how): how is Ways => how !== 'born' && says(tx, keeper).includes(crossingText(mint, how))) ?? null;
export const isEnded = (tx: VersionedTransactionResponse | null, mint: string, keeper: string) => says(tx, keeper).includes(endedText(mint));
export const readTx = (connection: Connection, signature: string) => connection.getTransaction(signature, ANY);

/** The transaction that left this mark, from the chain alone. Anybody can send something to that address, before and after, so ours is looked for by its text, and what has no text is only read as far as that is quick. */
const PAGES = 50, PLAIN = 150;
async function findMark<T>(connection: Connection, keeper: string, mark: Mark, text: string, take: (tx: VersionedTransactionResponse) => T | null): Promise<{ signature: string; at: number; what: T } | null> {
  const marker = await markerOf(keeper, mark), all: ConfirmedSignatureInfo[] = [];
  for (let i = 0, before: string | undefined; i < PAGES; i++) { const page = await connection.getSignaturesForAddress(marker, { before, limit: 1000 }, 'confirmed'); all.push(...page.filter(s => !s.err)); if (page.length < 1000) break; before = page.at(-1)!.signature; }
  const oldest = (list: ConfirmedSignatureInfo[]) => list.slice(-PLAIN).reverse();
  for (const s of [...oldest(all.filter(s => s.memo?.includes(text))), ...oldest(all.filter(s => !s.memo))]) { const tx = await readTx(connection, s.signature), what = tx && take(tx); if (what) return { signature: s.signature, at: (tx!.blockTime ?? 0) * 1000, what }; }
  return null;
}
export async function findCrossing(connection: Connection, mint: string, keeper: string): Promise<{ signature: string; at: number; how: Ways } | null> { const found = await findMark(connection, keeper, 'crossed', START(mint), tx => crossingIn(tx, mint, keeper)); return found && { signature: found.signature, at: found.at, how: found.what }; }
export async function findEnded(connection: Connection, mint: string, keeper: string): Promise<{ signature: string; at: number } | null> { const found = await findMark(connection, keeper, 'ended', endedText(mint), tx => isEnded(tx, mint, keeper) || null); return found && { signature: found.signature, at: found.at }; }
