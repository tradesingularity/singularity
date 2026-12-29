import { PublicKey, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import type { AddressLookupTableAccount, Connection, Keypair, TransactionInstruction } from '@solana/web3.js';
import bs58 from 'bs58';
import { readTx } from '../chain/crossing.ts';
import { COIN_ACCOUNT_SIZE, MAX_BYTES, budget, cosign, networkFee, priority, readTable } from '../chain/tx.ts';
import { refuse } from './gate.ts';
import type { Pass } from './gate.ts';

const nap = (ms: number) => new Promise(done => setTimeout(done, ms)), UNITS = 260_000;
/** What one ordinary step costs the wallet of a coin, in lamports. */
export const STEP = networkFee(1, UNITS);

/** Sent, but nobody could say whether it arrived. It can still arrive until the network is past `last`. */
export class Unsure extends Error { override name = 'Unsure'; signature: string; last: number; constructor(signature: string, last: number) { super('It never arrived.'); this.signature = signature; this.last = last; } }
/** The only place where a sealed wallet signs a transaction. Every one of them goes through the gate first, whoever built it. */
export class Hands {
  private a: Connection; private b: Connection; private both: Connection; private rents = new Map<number, number>();
  constructor(a: Connection, b: Connection, both: Connection) { this.a = a; this.b = b; this.both = both; }

  async send(pair: Keypair, pass: Pass, steps: TransactionInstruction[], o: { units?: number; tables?: AddressLookupTableAccount[] } = {}): Promise<string> {
    const { blockhash, lastValidBlockHeight } = await this.a.getLatestBlockhash('confirmed'), tx = new VersionedTransaction(new TransactionMessage({ payerKey: pair.publicKey, recentBlockhash: blockhash, instructions: [...budget(o.units ?? UNITS, await priority(this.a, undefined)), ...steps] }).compileToV0Message(o.tables));
    return this.carry(pair, pass, Buffer.from(tx.serialize()).toString('base64'), lastValidBlockHeight);
  }
  async carry(pair: Keypair, pass: Pass, base64: string, last: number, keys: string[] = []): Promise<string> {
    const tx = VersionedTransaction.deserialize(Buffer.from(base64, 'base64')), looked = tx.message.addressTableLookups.map(t => t.accountKey), found = looked.length ? await this.both.getMultipleAccountsInfo(looked, 'confirmed') : [];
    const wrong = await refuse(TransactionMessage.decompile(tx.message, { addressLookupTableAccounts: looked.flatMap((key, i) => readTable(key, found[i])) }).instructions, pass); if (wrong || !pair.publicKey.equals(pass.me)) throw new Error(`The gate stopped a transaction: ${wrong ?? 'the wrong wallet'}`);
    tx.sign([pair]); cosign(tx, keys); const raw = tx.serialize(), signature = bs58.encode(tx.signatures[0]), push = () => Promise.allSettled([this.a, this.b].map(c => c.sendRawTransaction(raw, { skipPreflight: true, maxRetries: 0 })));
    if (raw.length > MAX_BYTES) throw new Error(`A transaction is too large: ${raw.length} bytes.`); const first = await push(); if (first.every(r => r.status === 'rejected' && /verification failed|simulation failed/i.test(String(r.reason)))) throw new Error(`The network refused it: ${String((first[0] as PromiseRejectedResult).reason).slice(0, 300)}`);
    for (let i = 0; i < 200; i++) {
      await nap(i < 10 ? 250 : 600); const seen = (await Promise.all([this.a, this.b].map(c => c.getSignatureStatuses([signature]).catch(() => null)))).map(x => x?.value[0]), s = seen.find(x => x?.confirmationStatus === 'confirmed' || x?.confirmationStatus === 'finalized') ?? seen.find(Boolean);
      if (s?.confirmationStatus === 'confirmed' || s?.confirmationStatus === 'finalized') { if (s.err) throw new Error(`The network refused it: ${JSON.stringify(s.err)}`); return signature; }
      if (i % 8 === 7) { if (!s && Math.min(...(await Promise.all([this.a, this.b].map(c => c.getBlockHeight('confirmed').catch(() => 0))))) > last + 20) break; await push(); }
    }
    throw new Unsure(signature, last);
  }
  /** What became of it. null = not known yet, so it has to be asked again. */
  async landed(u: { signature: string; last: number }): Promise<boolean | null> {
    const both = [this.a, this.b], heights = await Promise.all(both.map(c => c.getBlockHeight('confirmed').catch(() => 0))), seen = await Promise.all(both.map(c => c.getSignatureStatuses([u.signature], { searchTransactionHistory: true }).then(r => ({ s: r.value[0] })).catch(() => null)));
    for (const x of seen) if (x?.s?.confirmationStatus === 'confirmed' || x?.s?.confirmationStatus === 'finalized') return !x.s.err;
    return seen.every(x => x && !x.s) && Math.min(...heights) > u.last + 20 ? false : null;
  }
  /** When the network took it, in ms. 0 when it doesn't say. */
  async time(signature: string): Promise<number> { for (let i = 0; i < 20; i++) { const t = (await readTx(this.a, signature).catch(() => null))?.blockTime; if (t) return t * 1000; await nap(400); } return 0; }
  /** What the network wants for keeping so many bytes, in lamports. */
  async rent(bytes = COIN_ACCOUNT_SIZE): Promise<number> { let r = this.rents.get(bytes); if (!r) this.rents.set(bytes, (r = await this.a.getMinimumBalanceForRentExemption(bytes))); return r; }
  /** a new address table works from the next slot on */
  async slots() { const s = await this.a.getSlot('confirmed'); while ((await this.a.getSlot('confirmed')) < s + 2) await nap(200); }
}
/** The gate gets the addresses straight from the chain and the keys, never from a plan. */
export const passOf = (k: { pair: Keypair; ref: { mint: string }; launcher: PublicKey }, route: { mint: string }[], child?: Pass['child']): Pass => ({ me: k.pair.publicKey, coin: new PublicKey(k.ref.mint), way: route.slice(0, -1).map(c => new PublicKey(c.mint)), human: k.launcher, child });
