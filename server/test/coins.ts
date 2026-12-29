// Coins without our server, straight on a private copy of Solana. For the tests of what the chain itself does.
import { Keypair, PublicKey, TransactionMessage, VersionedTransaction, type AddressLookupTableAccount, type Connection, type TransactionInstruction } from '@solana/web3.js';
import { AccountLayout } from '@solana/spl-token';
import { buildLaunch } from '../src/chain/launch.ts';
import type { Launch } from '../src/chain/launch.ts';
import type { Choices } from '../src/chain/rules.ts';
import { buildTrade } from '../src/chain/trade.ts';
import { ataOf, budget, coinAccount, cosign } from '../src/chain/tx.ts';
import type { CoinRef, Side } from '../src/chain/types.ts';
import { nap, send, type Receipt } from './surfnet.ts';

/** Counts what is broken, and says how long it took. */
export function counter() { let bad = 0; const t0 = Date.now(), ok = (what: string, v: unknown, more: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'BAD ', what, more, `${((Date.now() - t0) / 1000).toFixed(0)}s`); }; return { ok, end: () => { console.log(bad ? `${bad} broken` : 'everything works', `${((Date.now() - t0) / 1000).toFixed(0)}s`); return bad ? 1 : 0; } }; }
export const waitSlots = async (c: Connection, n = 2) => { const s = await c.getSlot('confirmed'); while ((await c.getSlot('confirmed')) < s + n) await nap(100); };
export const held = async (c: Connection, mint: string, owner: PublicKey): Promise<bigint> => { const info = coinAccount(await c.getAccountInfo(ataOf(new PublicKey(mint), owner), 'confirmed')); return info ? AccountLayout.decode(info.data).amount : 0n; };
export async function run(c: Connection, signer: Keypair, steps: TransactionInstruction[], o: { helpers?: Keypair[]; tables?: AddressLookupTableAccount[]; units?: number } = {}): Promise<Receipt> {
  const { blockhash } = await c.getLatestBlockhash('confirmed'), tx = new VersionedTransaction(new TransactionMessage({ payerKey: signer.publicKey, recentBlockhash: blockhash, instructions: [...(o.units ? budget(o.units) : []), ...steps] }).compileToV0Message(o.tables)); if (o.helpers?.length) tx.sign([signer, ...o.helpers]);
  return send(c, Buffer.from(tx.serialize()).toString('base64'), signer);
}
/** Sends the three transactions of a launch as a wallet would. */
export async function open(c: Connection, payer: Keypair, l: Launch): Promise<Receipt[]> {
  const out: Receipt[] = []; for (const [i, t] of l.transactions.entries()) {
    if (i === l.transactions.length - 1) await waitSlots(c); const r = await send(c, Buffer.from(cosign(VersionedTransaction.deserialize(Buffer.from(t, 'base64')), l.keys).serialize()).toString('base64'), payer);
    if (r.error) throw new Error(`launch, transaction ${i + 1}: ${JSON.stringify(r.error)}\n${r.logs.slice(-12).join('\n')}`); out.push(r);
  } return out;
}
export async function put(c: Connection, payer: Keypair, name: string, route: CoinRef[], keeper: PublicKey | null, o: Partial<Choices> & { first?: string; mint?: Keypair } = {}): Promise<{ ref: CoinRef; launch: Launch; receipts: Receipt[] }> {
  const { first, mint, ...choices } = o, launch = await buildLaunch(c, { payer: payer.publicKey.toBase58(), keeper: keeper?.toBase58() ?? null, name, ticker: name.toUpperCase().slice(0, 11), uri: `https://example.com/${name}.json`, parent: route.at(-1) ?? null, route, firstBuySol: first ?? '0', mint, ...choices }); return { ref: launch.coin, launch, receipts: await open(c, payer, launch) };
}
export async function trade(c: Connection, who: Keypair, route: CoinRef[], side: Side, amount: bigint) { const t = await buildTrade(c, { payer: who.publicKey.toBase58(), route, side, amount, slippageBps: 1000 }), r = await send(c, t.transaction, who); if (r.error) throw new Error(`${side}: ${JSON.stringify(r.error)}\n${r.logs.slice(-8).join('\n')}`); return { ...t, receipt: r }; }
