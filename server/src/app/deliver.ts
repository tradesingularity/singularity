// Brings signed transactions to the network and only says that something failed when the network said so. Both servers use it.
import { SendTransactionError, type Connection } from '@solana/web3.js';
import { ChainError } from '../chain/types.ts';
import { TOO_LITTLE } from './common.ts';

const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
/** a new address table works from the next slot on */
export async function slots(c: Connection) { let slot = 0; for (let i = 0; i < 80; i++) { const now = await c.getSlot('confirmed').catch(() => 0); slot ||= now; if (slot && now >= slot + 2) break; await nap(250); } }
/** Sends it again and again until the network has it, as wallets do. It only says that something failed when the network said so. */
export async function deliver(c: Connection, { raw, signature, last }: { raw: Uint8Array; signature: string; last: number }, failed: string, taken: () => void = () => {}) {
  const height = () => c.getBlockHeight('confirmed').catch(() => 0), asked = (old: boolean) => c.getSignatureStatuses([signature], { searchTransactionHistory: old }).catch(() => null); let late = false;
  for (let i = 0; ; i++) try { await c.sendRawTransaction(raw, { preflightCommitment: 'confirmed', maxRetries: 0 }); break; } catch (x) {
    if (!(x instanceof SendTransactionError) || !/simulation failed: |verification fail/i.test(x.message) || /already been processed|AlreadyProcessed/i.test(x.message)) break; // any other error: it may still have gone through
    // One of the network's computers is a little behind, or it is too old by now. Then this answer comes even when it went through long ago, so it says nothing yet: look for it below.
    if (/Blockhash ?not ?found/i.test(x.message)) { if (i < 8 && (await height()) <= last) { await nap(500); continue; } late = true; break; }
    if ((await asked(true))?.value[0]) break; throw explain(x, failed);
  }
  if (!late) taken();
  for (let i = 0; i < 120; i++) {
    await nap(i < 10 ? 250 : 600); let v = await asked(late && !i), s = v?.value[0];
    // too old for the network by now, and nobody has it, not even among the old ones: it can never go through any more
    if (i % 10 === 9 && !s && (await height()) > last + 20) { await nap(1500); v = await asked(true); s = v?.value[0]; if (v && !s) throw explain('Blockhash not found', failed); }
    if (s && late) { late = false; taken(); }
    if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') { if (s.err) throw explain(s.err, failed); return; }
    if (i % 4 === 3) c.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 }).catch(() => {});
  }
  throw new ChainError(`We don’t know yet whether it went through. Look at your wallet before you try again. Its number starts with ${signature.slice(0, 8)}.`);
}
function explain(x: unknown, failed: string) {
  const text = typeof x === 'string' ? x : x instanceof Error ? `${x.message} ${((x as { logs?: string[] }).logs ?? []).join(' ')}` : JSON.stringify(x), say = (why: string) => Object.assign(new ChainError(`${why} ${failed}`), { refused: true });
  if (TOO_LITTLE.test(text)) return Object.assign(say('The price moved too much while you were signing.'), { moved: true }); if (/insufficient|InvalidAccountForFee|0x1\b/i.test(text)) return say('This wallet does not have enough SOL for that.'); if (/BlockhashNotFound|Blockhash not found/i.test(text)) return say('This took too long.');
  console.error('Refused by the network:', text.slice(0, 600)); return say('The network refused it.');
}
