import { Connection } from '@solana/web3.js';

export const isLocal = (rpc: string) => ['127.0.0.1', 'localhost', '[::1]'].includes(new URL(rpc).hostname);
/** true only for a private copy of Solana on this computer */
export const isCopy = async (rpc: string) => isLocal(rpc) && 'surfnet-version' in (await new Connection(rpc).getVersion().catch(() => ({})));
