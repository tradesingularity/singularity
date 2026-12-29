// Where the keys come from: Phala's simulator and the stand-in. Run: node test/sealer.ts
import { mkdtempSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { standInSealer, type Sealer } from '../src/keeper/sealer.ts';
import { startSimulator } from './simulator.ts';

let bad = 0; const ok = (what: string, v: unknown, more: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'BAD ', what, more); }, dir = mkdtempSync(join(tmpdir(), 'singularity-sealer-')), file = join(dir, 'secret'), at = async (s: Sealer, p: string) => (await s.key(p)).publicKey.toBase58();
const same = async (name: string, a: Sealer, b: Sealer) => { const list = await Promise.all([at(a, 'singularity/coin/A'), at(a, 'singularity/coin/B'), at(b, 'singularity/coin/A')]); ok(`${name}: the same path gives the same key, also after a restart`, list[0] === list[2]); ok(`${name}: another path gives another key`, list[0] !== list[1]); ok(`${name}: it says practice, and has no proof of a chip`, a.sealed === 'practice' && (await a.quote(new Uint8Array(32))) === null, a.note); ok(`${name}: it names its code`, /^[0-9a-f]{64}$/.test(a.code)); };
try {
  await same('stand-in', standInSealer(file), standInSealer(file)); ok('only this user can read the secret of the stand-in', (statSync(file).mode & 0o77) === 0); ok('another secret gives other keys', (await at(standInSealer(join(dir, 'other')), 'a')) !== (await at(standInSealer(file), 'a')));
  const one = await startSimulator(); if (!one) console.log('--   the simulator is not here, so it was not tested'); else { const two = await startSimulator(); await same('simulator', one.sealer, two!.sealer); await Promise.all([one.stop(), two!.stop()]); }
} catch (x) { ok('stopped', false, x); } finally { rmSync(dir, { recursive: true, force: true }); } console.log(bad ? `${bad} broken` : 'everything works'); process.exit(bad ? 1 : 0);
