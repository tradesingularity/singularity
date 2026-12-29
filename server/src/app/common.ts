// What both servers need: which pictures are fine, and whether a signed transaction is still the one that was prepared.
import type { VersionedTransaction } from '@solana/web3.js';
import { didSign } from '../chain/entry.ts';

/** true when the wallet that pays really signed exactly this */
export const signed = (tx: VersionedTransaction) => didSign(tx.message.staticAccountKeys[0], tx.message.serialize(), tx.signatures[0]);
/** The page always sends a small square. Width and height are read from the file itself, because a tiny file can unpack into a giant picture. */
export const KINDS: [string, (b: Buffer) => boolean, (b: Buffer) => [number, number]][] = [
  ['png', b => b.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) && b.toString('latin1', 12, 16) === 'IHDR', b => [b.readUInt32BE(16), b.readUInt32BE(20)]],
  ['webp', b => b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP', b => { const kind = b.toString('latin1', 12, 16), n = kind === 'VP8L' ? b.readUInt32LE(21) : 0; return kind === 'VP8 ' ? [b.readUInt16LE(26) & 0x3fff, b.readUInt16LE(28) & 0x3fff] : kind === 'VP8L' ? [(n & 0x3fff) + 1, ((n >> 14) & 0x3fff) + 1] : [b.readUIntLE(24, 3) + 1, b.readUIntLE(27, 3) + 1]; }],
];
/** Phantom and others may put their own safety checks into a trade before signing (lighthouse.voyage). */
const GUARD = 'L2TExMFKdjpN9kozasaurPirfHy9P8sbXoAN1qA3S95';
/** Raydium's TooLittleOutputReceived. Long logs are cut off before its name, so the number counts too. */
export const TOO_LITTLE = /TooLittleOutputReceived|"Custom":6018\b|0x1782\b/;
export type Shape = { id: string; parts: string[] }; export type Kind = 'trade' | 'launch';
/** What a transaction does: every step with its program, its data and all accounts it works on. */
export const shape = (tx: VersionedTransaction): Shape => {
  const keys = tx.message.staticAccountKeys.map(String), looked = tx.message.addressTableLookups, all = [...keys, ...looked.flatMap(t => t.writableIndexes.map(i => `${t.accountKey}#${i}`)), ...looked.flatMap(t => t.readonlyIndexes.map(i => `${t.accountKey}#${i}`))];
  return { id: `${tx.message.recentBlockhash} ${keys[0]} ${keys.slice(1, tx.message.header.numRequiredSignatures).sort().join(' ')}`, parts: tx.message.compiledInstructions.map(ix => `${keys[ix.programIdIndex]} ${Buffer.from(ix.data).toString('hex')} ${ix.accountKeyIndexes.map(i => all[i]).join(' ')}`) };
};
/** true when `now` is `ours` in the same order, with nothing added but such checks */
export const guarded = (ours: Shape, now: Shape) => { let i = 0; for (const p of now.parts) if (p === ours.parts[i]) i++; else if (!p.startsWith(`${GUARD} `)) return false; return ours.id === now.id && i === ours.parts.length; };
/** One household usually has a whole block of the long addresses, so they count as one visitor. */
export const visitor = (ip: string) => { if (!ip.includes(':') || ip.startsWith('::ffff:')) return ip; const [a, b = ''] = ip.split('::'), x = a.split(':').filter(Boolean), y = b.split(':').filter(Boolean); return [...x, ...Array<string>(Math.max(0, 8 - x.length - y.length)).fill('0'), ...y].slice(0, 4).join(':'); };
