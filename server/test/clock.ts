// What only the private copy can do: let time pass. Its time is ahead of this computer afterwards.
import { SYSVAR_CLOCK_PUBKEY } from '@solana/web3.js';
import type { Connection } from '@solana/web3.js';

const ask = async (c: Connection, method: string, params: unknown[]) => { const r = await (await fetch(c.rpcEndpoint, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json() as { result?: unknown; error?: { message: string } }; if (r.error) throw new Error(`${method}: ${r.error.message}`); return r.result; };
export const chainTime = async (c: Connection) => Number((await c.getAccountInfo(SYSVAR_CLOCK_PUBKEY, 'confirmed'))!.data.readBigInt64LE(32));
export async function travel(c: Connection, seconds: number): Promise<void> { const now = await chainTime(c); await ask(c, 'surfnet_timeTravel', [{ absoluteTimestamp: (now + seconds) * 1000 }]); }
