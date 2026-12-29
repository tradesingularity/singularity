import { createHash, createPrivateKey, createPublicKey, sign, verify } from 'node:crypto';
import { PublicKey } from '@solana/web3.js';
import type { Keypair } from '@solana/web3.js';
import bs58 from 'bs58';
import type { How } from './rules.ts';
import type { CoinRef } from './types.ts';

export const KINDS = ['launch-born', 'step', 'crossed', 'sold', 'collect', 'costs', 'update', 'answer', 'page', 'launch', 'wait', 'rest'] as const;
export type Kind = (typeof KINDS)[number];
/** One line in a coin's log. The keeper writes it, and the coin's sealed wallet signs it. */
export type Entry = { id: string; coin: string; /** ms, in the time of the network */ at: number; kind: Kind; /** one plain sentence, or the words themselves for an update */ text: string; /** the reason the mind gave */ why: string; /** what it cost, in plain words */ cost: string | null; /** the transaction, when there is one */ signature: string | null; seal: string };
/** What the market server needs besides the line, signed on its own. */
export type More = { /** dollars, for a takeover */ usd?: number; how?: How; /** the new description */ about?: string; /** which message it answers */ to?: string };
export type Letter = { entry: Entry; more: More; moreSeal: string };
/** A launch by an AI, told to the market before it is sent, so the market finds the coin even when the keeper stops halfway. `by` is the AI's own coin. */
export type Plan = { by: string; ref: CoinRef; name: string; ticker: string; about: string };
export type SealedPlan = { plan: Plan; seal: string };

/** What the seal is a signature of. It starts with words, so it can never be a transaction. */
export const sealText = (e: Omit<Entry, 'seal'>) => `Singularity log\n${JSON.stringify([e.id, e.coin, e.at, e.kind, e.text, e.why, e.cost, e.signature])}`;
const planText = (p: Plan) => `Singularity plan\n${JSON.stringify(p)}`, moreText = (id: string, more: More) => `Singularity log, more\n${JSON.stringify([id, more])}`;

const der = (head: string, key: Uint8Array) => Buffer.concat([Buffer.from(head, 'hex'), key]);
export const signText = (pair: Keypair, text: string) => bs58.encode(sign(null, Buffer.from(text), createPrivateKey({ key: der('302e020100300506032b657004220420', pair.secretKey.subarray(0, 32)), format: 'der', type: 'pkcs8' })));
/** true when the wallet with this address really signed exactly this */
export const didSign = (who: PublicKey, what: string | Uint8Array, signature: Uint8Array) => signature.length === 64 && verify(null, typeof what === 'string' ? Buffer.from(what) : what, createPublicKey({ key: der('302a300506032b6570032100', who.toBytes()), format: 'der', type: 'spki' }), signature);

export const seal = (pair: Keypair, e: Omit<Entry, 'seal'>, more: More = {}): Letter => ({ entry: { ...e, seal: signText(pair, sealText(e)) }, more, moreSeal: signText(pair, moreText(e.id, more)) });
const bytes = (text: unknown) => { try { return bs58.decode(String(text).slice(0, 90)); } catch { return new Uint8Array(); } };
export const isSealed = (keeper: PublicKey, e: Entry) => didSign(keeper, sealText(e), bytes(e.seal));
export const isLetter = (keeper: PublicKey, l: Letter) => isSealed(keeper, l.entry) && didSign(keeper, moreText(l.entry.id, l.more), bytes(l.moreSeal));
export const sealPlan = (pair: Keypair, plan: Plan): SealedPlan => ({ plan, seal: signText(pair, planText(plan)) });
export const isPlan = (keeper: PublicKey, p: SealedPlan) => didSign(keeper, planText(p.plan), bytes(p.seal));
/** What people sign with their wallet, for free. "I am here" counts for all coins of that wallet, and a message goes to the AI of one coin. */
export type Sign = { wallet: string; /** ms */ at: number; signature: string };
export const hereText = (s: Pick<Sign, 'wallet' | 'at'>) => `Singularity: I am here. ${s.wallet} ${s.at}`;
export const askText = (o: { mint: string; text: string; at: number }) => `Singularity: a message for ${o.mint}\ntext: ${o.text}\nat: ${o.at}`;
/** How old such a signature may be when it arrives, in ms. */
export const FRESH = 5 * 60_000;
export const didSay = (wallet: string, text: string, signature: unknown) => { try { return didSign(new PublicKey(wallet), text, bytes(signature)); } catch { return false; } };
/** A message of a holder to an AI, as the keeper gets it. */
export type Question = { id: string; from: string; text: string; at: number; signature: string };
/** The file with the public description of a coin an AI launches. Both sides work out the same name. */
export const fileOf = (mint: string) => `${createHash('sha256').update(mint).digest('hex').slice(0, 24)}.json`;
