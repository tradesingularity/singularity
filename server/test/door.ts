// A keeper for tests: keys from a throwaway secret, both connections to the same private copy of Solana. Idle, it only tells addresses.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { standIn } from '../src/keeper/mind.ts';
import { standInSealer } from '../src/keeper/sealer.ts';
import { startKeeper, type KeeperSettings } from '../src/keeper/start.ts';
import { freePort } from './surfnet.ts';

export async function door(rpc: string, dir: string, more: Partial<KeeperSettings> = {}) {
  mkdirSync(dir, { recursive: true }); return startKeeper({ rpc, rpc2: rpc, market: 'http://127.0.0.1:1', port: await freePort(), sealer: standInSealer(join(dir, 'practice-secret')), mind: standIn, idle: true, ...more });
}
