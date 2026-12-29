import { PublicKey } from '@solana/web3.js';
import type { ConfirmedSignatureInfo, Connection, VersionedTransactionResponse } from '@solana/web3.js';
import { AccountLayout } from '@solana/spl-token';
import { SUPPLY } from '../chain/config.ts';
import { readTx } from '../chain/crossing.ts';
import { parentKey, poolAddresses } from '../chain/pool.ts';
import type { CoinRef } from '../chain/types.ts';

/** How many transactions one look reads, how many more pages of long lists, and how far lists of the network can be behind, in slots. */
const AT_A_LOOK = 120, PAGES = 10, PAGE = 1000, LATE = 40, ACCOUNTS = 20;
/** For the opening of a pool: how many pages are read, and how many of the oldest are looked at. */
const LONG = 100, OLDEST = 200;
/** Reading the list of one address. A long one is read over several looks. */
type Walk = { /** everything up to this one is read */ until?: string; /** where each connection goes on */ next: (string | null)[]; /** a long list is being read */ long: boolean; /** where the next reading may start, once this one is done */ top: ConfirmedSignatureInfo | null };
const nap = (ms: number) => new Promise(done => setTimeout(done, ms));
type Seen = { /** the coins of the human became fewer in it */ fewer: boolean; /** he signed it, and when, in network seconds */ sign: number | null; /** accounts of his that it touched */ accounts: string[] };

/** What one transaction says about the human. All of his accounts for this coin are counted together, so moving coins between them changes nothing. */
export function readAct(tx: VersionedTransactionResponse, human: string, mint: string): Seen {
  const { message } = tx.transaction, keys = message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses }), list = (which: 'preTokenBalances' | 'postTokenBalances') => (tx.meta?.[which] ?? []).filter(b => b.mint === mint && b.owner === human), sum = (which: 'preTokenBalances' | 'postTokenBalances') => list(which).reduce((n, b) => n + BigInt(b.uiTokenAmount.amount), 0n);
  const signers = message.staticAccountKeys.slice(0, message.header.numRequiredSignatures).map(String);
  return { fewer: !tx.meta?.err && sum('postTokenBalances') < sum('preTokenBalances'), sign: signers.includes(human) ? tx.blockTime ?? 0 : null, accounts: [...new Set([...list('preTokenBalances'), ...list('postTokenBalances')].map(b => String(keys.get(b.accountIndex))))] };
}

/** true for the transaction in which the vault of the pool got the supply. Before it, only the launcher had coins, so nobody else can make one that looks like it. */
export function opens(tx: VersionedTransactionResponse, vault: string, mint: string): boolean {
  const keys = tx.transaction.message.getAccountKeys({ accountKeysFromLookups: tx.meta?.loadedAddresses }), of = (which: 'preTokenBalances' | 'postTokenBalances') => BigInt((tx.meta?.[which] ?? []).find(b => b.mint === mint && String(keys.get(b.accountIndex)) === vault)?.uiTokenAmount.amount ?? 0);
  return !tx.meta?.err && of('preTokenBalances') <= SUPPLY / 1000n && of('postTokenBalances') > SUPPLY / 1000n;
}
/** The transaction that opened the pool. It names the address of the locked position. Others can name it too, even before, so each of the oldest is looked at. */
export async function openingOf(c: Connection, coin: CoinRef): Promise<{ signature: string; slot: number; at: number }> {
  const key = new PublicKey(coin.position), vault = poolAddresses(new PublicKey(coin.mint), parentKey(coin), coin).vaultCoin.toBase58(), looked = new Set<string>();
  for (let t = 0; t < 6; t++, await nap(500)) { // such lists can be a moment late
    const all: ConfirmedSignatureInfo[] = []; for (let i = 0, before: string | undefined; i < LONG; i++) { const page = await c.getSignaturesForAddress(key, { before, limit: PAGE }, 'confirmed'); all.push(...page.filter(s => !s.err)); if (page.length < PAGE) break; before = page.at(-1)!.signature; }
    for (const s of all.slice(-OLDEST).reverse()) { if (looked.has(s.signature)) continue; const tx = await readTx(c, s.signature).catch(() => null); if (!tx) continue; looked.add(s.signature); if (opens(tx, vault, coin.mint)) return { signature: s.signature, slot: s.slot, at: s.blockTime ?? tx.blockTime ?? 0 }; }
  }
  throw new Error('The launch of this coin was not found.');
}

/**
 * Watches the wallet that launched one coin, through both connections.
 * It reads every transaction since the launch that names this wallet or one of its accounts for the coin. Whether coins left is only believed when both say so. A sign of life counts when one of them shows it.
 * It remembers nothing that could be lost: started from nothing, it reads everything since the launch again.
 */
export class Human {
  /** He sold or moved away some of his coins. This never goes back. */
  fewer = false; /** the last transaction he signed, in network seconds */ sign: number; /** everything there is was read, and both connections said the same */ fine = false;
  private both: [Connection, Connection]; private wallet: PublicKey; private coin: CoinRef; private from: { signature: string; slot: number }; private accounts = new Set<string>(); private had: { units: bigint; slots: [number, number] } | null = null;
  private walks = new Map<string, Walk>(); private open = new Map<string, number>(); private done = new Map<string, number>();
  constructor(a: Connection, b: Connection, coin: CoinRef, wallet: PublicKey, opening: { signature: string; slot: number; at: number }) { this.both = [a, b]; this.coin = coin; this.wallet = wallet; this.from = opening; this.sign = opening.at; }

  async look(): Promise<void> {
    this.fine = false; const steady = await this.count(), spare = { pages: PAGES }, tops: [Walk, ConfirmedSignatureInfo][] = []; let whole = true;
    for (const address of [...this.accounts, this.wallet.toBase58()]) { const { list, walk } = await this.list(address, spare); whole &&= !walk.long; for (const s of list) if (s.slot >= this.from.slot && s.signature !== this.from.signature && !this.done.has(s.signature)) this.open.set(s.signature, s.slot); if (walk.top) tops.push([walk, walk.top]); }
    // coins that left are the most urgent, so the newest come first
    const now = [...this.open].sort((x, y) => y[1] - x[1]).slice(0, AT_A_LOOK); for (let i = 0; i < now.length; i += 6) await Promise.all(now.slice(i, i + 6).map(([signature, slot]) => this.read(signature, slot)));
    // only when nothing older is left to read may the next look start later
    let oldest = Infinity; for (const slot of this.open.values()) oldest = Math.min(oldest, slot); for (const [w, top] of tops) if (w.next.every(n => n === null) && oldest > top.slot) { w.until = top.signature; w.long = false; w.top = null; }
    if (!this.open.size && whole) { let newest = 0; for (const slot of this.done.values()) newest = Math.max(newest, slot); for (const [s, slot] of this.done) if (slot < newest - LATE * 50 && this.done.size > 2000) this.done.delete(s); }
    this.fine = steady && whole && !this.open.size;
  }

  /** What he has right now. When that is less than before, coins left, whatever the lists say. false = the two connections don't agree. */
  private async count(): Promise<boolean> {
    const [x, y] = await Promise.all(this.both.map(async c => { const { value, context } = await c.getTokenAccountsByOwner(this.wallet, { mint: new PublicKey(this.coin.mint) }, 'confirmed'); return { slot: context.slot, list: value.map(v => ({ key: v.pubkey.toBase58(), units: AccountLayout.decode(v.account.data).amount })) }; })), sum = (l: typeof x.list) => l.reduce((n, v) => n + v.units, 0n), units = sum(x.list);
    for (const v of [...x.list, ...y.list].sort((p, q) => (p.units > q.units ? -1 : 1))) if (this.accounts.size < ACCOUNTS) this.accounts.add(v.key);
    if (units !== sum(y.list) || Math.min(x.slot, y.slot) < this.from.slot) return false; const slots: [number, number] = [x.slot, y.slot];
    if (this.had && (slots[0] < this.had.slots[0] || slots[1] < this.had.slots[1])) return false; // one of them is behind
    if (this.had && units < this.had.units) this.fewer = true; this.had = { units, slots }; return true;
  }

  /** New transactions that name this address, from both connections: always the newest page, and of a long list as much more as this look can spare. The next look goes on where this one stopped. */
  private async list(address: string, spare: { pages: number }): Promise<{ list: ConfirmedSignatureInfo[]; walk: Walk }> {
    const key = new PublicKey(address), w: Walk = this.walks.get(address) ?? { next: [null, null], long: false, top: null }; this.walks.set(address, w);
    const read = (c: Connection, before?: string) => c.getSignaturesForAddress(key, { before, until: w.until, limit: PAGE }, 'confirmed'), rest = (page: ConfirmedSignatureInfo[]) => (page.length < PAGE || page.at(-1)!.slot < this.from.slot ? null : page.at(-1)!.signature);
    const lists = await Promise.all(this.both.map(c => read(c))), fresh = !w.long; if (fresh) { w.next = lists.map(rest); w.long = w.next.some(Boolean); }
    while (w.next.some(Boolean) && spare.pages > 0) { spare.pages--; await Promise.all(this.both.map(async (c, i) => { const before = w.next[i]; if (!before) return; const page = await read(c, before); lists[i] = [...lists[i], ...page]; w.next[i] = rest(page); })); }
    // lists can be a moment late, so the next reading starts at one that both have and that is a little older
    if (fresh) { const slot = Math.min(...lists.map(l => l[0]?.slot ?? 0)), there = new Set(lists[1].map(s => s.signature)); w.top = lists[0].find(s => s.slot < slot - LATE && there.has(s.signature)) ?? null; if (w.next.every(n => n === null)) w.long = false; }
    else if (w.next.every(n => n === null) && !w.top) w.long = false;
    return { list: lists.flat(), walk: w };
  }

  /** One transaction, as both connections tell it. Until both do and agree, it stays open and nothing counts as silence. */
  private async read(signature: string, slot: number) {
    const [x, y] = await Promise.all(this.both.map(c => readTx(c, signature).then(tx => tx && readAct(tx, this.wallet.toBase58(), this.coin.mint), () => null)));
    for (const s of [x, y]) if (s?.sign) this.sign = Math.max(this.sign, s.sign); if (!x || !y) return; for (const s of [x, y]) for (const a of s.accounts) if (this.accounts.size < ACCOUNTS) this.accounts.add(a);
    if (x.fewer !== y.fewer || (x.sign === null) !== (y.sign === null)) return; if (x.fewer) this.fewer = true; this.open.delete(signature); this.done.set(signature, slot);
  }
}
