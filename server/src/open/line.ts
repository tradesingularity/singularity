// The way to Solana. Two free public lines: when the first one is busy, the second one answers what it can.
import { Connection } from '@solana/web3.js';

const nap = (ms: number) => new Promise(done => setTimeout(done, ms)), MOST = 6;
export function lineTo(first: string, second?: string): Connection {
  const ask = async (to: string, init: RequestInit) => fetch(to, { ...init, signal: AbortSignal.timeout(12_000) });
  const go = async (_: unknown, init?: RequestInit): Promise<Response> => {
    // a signed transaction goes to both at once. It can only count one time, and more computers hear of it
    if (second && /"method":"sendTransaction"/.test(String(init?.body))) void ask(second, init!).catch(() => {});
    let last: unknown = null;
    for (let i = 0; i < MOST; i++) {
      const to = second && i % 2 ? second : first;
      try { const r = await ask(to, init!); if (r.ok) return r; last = r; } catch (x) { last = x; }
      if (!second || i % 2) await nap(350 * (i + 1));
    }
    if (last instanceof Response) return last; throw last;
  };
  return new Connection(first, { commitment: 'confirmed', disableRetryOnRateLimit: true, fetch: go as never });
}
