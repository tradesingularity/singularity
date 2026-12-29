'use client';
import { useSyncExternalStore } from 'react';
import { ask } from './market';

export type Wallet = { name: string; address: string; sign: (transactions: string[]) => Promise<string[]>; /** signs words, not money. base58 */ say?: (text: string) => Promise<string>; leave?: () => void };
/** a launch that was paid for but is not open yet */
export type Half = { mint: string; name: string; ticker: string };
type Held = { wallet: Wallet | null; sol: number; coins: Record<string, string>; halves: Half[]; busy: boolean };

/** Shows the server that a launch was started here, so it hands out the very same plan again and not a second one. */
const TICKETS = 'singularity-launches', kept = (): Record<string, string> => { try { return JSON.parse(localStorage.getItem(TICKETS) ?? '{}') as Record<string, string>; } catch { return {}; } };
export const tickets = { of: (mint: string) => kept()[mint], keep: (mint: string, ticket: string) => { try { localStorage.setItem(TICKETS, JSON.stringify(Object.fromEntries([...Object.entries(kept()).filter(([k]) => k !== mint), [mint, ticket]].slice(-20)))); } catch { /* a private window */ } } };

const ABC = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const base58 = (b: Uint8Array) => { let n = 0n, s = ''; for (const x of b) n = n * 256n + BigInt(x); while (n > 0n) { s = ABC[Number(n % 58n)] + s; n /= 58n; } for (const x of b) { if (x) break; s = '1' + s; } return s; };
const from64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0)), to64 = (b: Uint8Array) => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s); };
/** the short numbers Solana puts in front of a list */
const count = (b: Uint8Array, at: number) => { let n = 0, k = 0; for (;;) { const x = b[at + k]; n |= (x & 127) << (7 * k++); if (!(x & 128)) return { n, next: at + k }; } };

/** Puts one signature into its place in a transaction. The rest stays exactly as it was. */
export async function signInto(tx: Uint8Array, address: string, sign: (message: Uint8Array) => Promise<Uint8Array>) {
  const sigs = count(tx, 0), start = sigs.next + sigs.n * 64, message = tx.slice(start), head = message[0] & 128 ? 1 : 0, keys = count(message, head + 3); let at = -1; for (let i = 0; i < message[head]; i++) if (base58(message.slice(keys.next + i * 32, keys.next + i * 32 + 32)) === address) at = i;
  if (at < 0) throw new Error('This transaction is for another wallet.'); const out = tx.slice(); out.set(await sign(message), sigs.next + at * 64); return out;
}

/** A throwaway wallet for the practice market. It only ever holds fake money, so its key may live in the browser. */
async function practice(): Promise<Wallet> {
  const KEY = 'singularity-practice', saved = localStorage.getItem(KEY); let key: CryptoKey, address: string;
  if (saved) { const s = JSON.parse(saved) as { key: string; address: string }; key = await crypto.subtle.importKey('pkcs8', from64(s.key), 'Ed25519', false, ['sign']); address = s.address; } else {
    const pair = (await crypto.subtle.generateKey('Ed25519', true, ['sign', 'verify'])) as CryptoKeyPair; key = pair.privateKey; address = base58(new Uint8Array(await crypto.subtle.exportKey('raw', pair.publicKey))); localStorage.setItem(KEY, JSON.stringify({ key: to64(new Uint8Array(await crypto.subtle.exportKey('pkcs8', key))), address }));
  }
  const say = async (text: string) => base58(new Uint8Array(await crypto.subtle.sign('Ed25519', key, new TextEncoder().encode(text))));
  return { name: 'Test wallet', address, say, sign: (list) => Promise.all(list.map(async (t) => to64(await signInto(from64(t), address, async (m) => new Uint8Array(await crypto.subtle.sign('Ed25519', key, m as BufferSource)))))) };
}

// Real wallets introduce themselves to the page through the Wallet Standard, so none of them has to be built in.
type Account = { address: string; chains: readonly string[] };
export type Standard = { name: string; icon: string; chains: readonly string[]; features: Record<string, Record<string, unknown>> };
const CHAIN = 'solana:mainnet';
class Purse {
  now: Held = { wallet: null, sol: 0, coins: {}, halves: [], busy: false }; found: Standard[] = []; private tell = new Set<() => void>(); private looked = false; private near = '';
  subscribe = (f: () => void) => { this.tell.add(f); return () => void this.tell.delete(f); }; snapshot = () => this.now;
  private set(v: Partial<Held>) { this.now = { ...this.now, ...v }; for (const f of this.tell) f(); }

  look() {
    if (this.looked) return; this.looked = true; const api = { register: (...list: Standard[]) => { for (const w of list) if (w.chains.includes(CHAIN) && w.features['standard:connect'] && w.features['solana:signTransaction'] && !this.found.includes(w)) this.found = [...this.found, w]; this.set({}); return () => {}; } };
    addEventListener('wallet-standard:register-wallet', (e) => (e as CustomEvent<(a: typeof api) => void>).detail(api)); dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: api }));
  }
  /** Comes back to the practice wallet after a reload. */
  async back() { if (!this.now.wallet && localStorage.getItem('singularity-practice')) await this.practice(false).catch(() => {}); }
  async practice(money = true) {
    this.set({ busy: true }); try { const wallet = await practice(); this.set({ wallet }); await this.refresh(); if (money && this.now.sol < 1) await this.more(); } finally { this.set({ busy: false }); }
  }
  async more() { const w = this.now.wallet!; this.take(await ask('/money', { wallet: w.address })); }
  async connect(w: Standard) {
    this.set({ busy: true });
    try {
      const { accounts } = await (w.features['standard:connect'].connect as () => Promise<{ accounts: Account[] }>)().catch((x: Error) => { throw new Error(/reject|denied|cancel|declin|closed/i.test(String(x?.message)) ? `You closed ${w.name} without connecting. Nothing happened.` : `${w.name} could not connect. Open it, unlock it and try again.`); }), account = accounts.find((a) => a.chains.includes(CHAIN)); if (!account) throw new Error(accounts.length ? `${w.name} is set to a test network. Switch it to Solana mainnet and try again.` : `${w.name} has no Solana account yet. Make one there and try again.`);
      const sign = w.features['solana:signTransaction'].signTransaction as (...o: { account: Account; transaction: Uint8Array; chain: string }[]) => Promise<{ signedTransaction: Uint8Array }[]>;
      const words = w.features['solana:signMessage']?.signMessage as undefined | ((o: { account: Account; message: Uint8Array }) => Promise<{ signature: Uint8Array }[]>);
      this.set({ wallet: { name: w.name, address: account.address, say: words && (async (text) => base58((await words({ account, message: new TextEncoder().encode(text) }))[0].signature)), sign: async (list) => (await sign(...list.map((t) => ({ account, transaction: from64(t), chain: CHAIN })))).map((s) => to64(s.signedTransaction)), leave: () => void (w.features['standard:disconnect']?.disconnect as (() => Promise<void>) | undefined)?.() } }); await this.refresh();
    } finally { this.set({ busy: false }); }
  }
  async say(text: string) { const w = this.now.wallet; if (!w?.say) throw new Error('This wallet can’t sign a message.'); try { return await w.say(text); } catch { throw new Error('You closed the wallet without signing. Nothing changed.'); } }
  /** Opens the wallet window. need: how much SOL somebody wants to spend right now */
  show(need = 0) { dispatchEvent(new CustomEvent('purse', { detail: need })); }
  leave() { this.now.wallet?.leave?.(); this.set({ wallet: null, sol: 0, coins: {}, halves: [] }); }
  private take(v: { sol: string; coins: Record<string, string>; halves: Half[] }) { this.set({ sol: Number(v.sol) / 1e9, coins: v.coins, halves: v.halves }); }
  /** Asks again when the network fails for a moment, so nobody sits in front of an empty wallet. */
  async refresh() {
    for (let i = 0; ; i++) {
      const w = this.now.wallet; if (!w) return;
      try { const v = await ask<Parameters<Purse['take']>[0]>(`/wallet/${w.address}${this.near && `?with=${this.near}`}`); if (this.now.wallet === w) this.take(v); return; } catch (x) { if (i === 3) throw x; await new Promise((r) => setTimeout(r, 500 * 2 ** i)); }
    }
  }
  /** Counts this coin too, even when it came from somewhere else than a trade we saw. */
  see(mint: string) { if (this.near !== mint) { this.near = mint; void this.refresh().catch(() => {}); } }
  /** Lets the wallet sign and hands it on. Resolves when the network has it. */
  async send<T>(transactions: string[], signed?: () => void, broke?: () => void): Promise<T> {
    let list: string[]; try { list = await this.now.wallet!.sign(transactions); } catch (x) { throw new Error(/reject|denied|cancel|declin/i.test(String((x as Error)?.message)) ? 'You closed the wallet without signing. Nothing happened.' : `The wallet could not sign it. ${(x as Error)?.message ?? ''}`.trim()); }
    // When the line breaks now, it may have gone through already. So the very same signed one is sent again, which can never count twice, and nobody is told to try again before that is clear.
    signed?.(); try {
      for (let i = 0, lost = false; ; i++) try { return await ask<T>('/send', { transactions: list }); } catch (e) {
        const x = e as Error & { unclear?: boolean; refused?: boolean }; if (!x.unclear && (!lost || x.refused)) throw x; lost = true; broke?.();
        if (!x.unclear || i === 6) throw new Error('The line broke, so we don’t know yet whether it went through. Look at your wallet before you try again.'); await new Promise((r) => setTimeout(r, 1000 * 2 ** Math.min(i, 3)));
      }
    } finally { void this.refresh().catch(() => {}); }
  }
}
export const purse = new Purse(); const none = purse.now;
export const useWallet = () => useSyncExternalStore(purse.subscribe, purse.snapshot, () => none);
