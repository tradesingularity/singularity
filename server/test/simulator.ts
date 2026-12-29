// Phala's own simulator of dstack, when its files are in server/.dstack (see .gitignore). Its keys are public: practice only.
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dstack } from '../src/keeper/sealer.ts';
import { nap } from './surfnet.ts';

const home = fileURLToPath(new URL('../.dstack', import.meta.url)), program = join(home, 'dstack-simulator');
/** null when it is not there or does not start */
export async function startSimulator() {
  if (!existsSync(program)) return null; const dir = mkdtempSync(join(tmpdir(), 'singularity-dstack-')); cpSync(home, dir, { recursive: true, filter: f => f !== program });
  const child = spawn(program, [], { cwd: dir, stdio: 'ignore' }), gone = new Promise<void>(done => { child.once('exit', () => done()); child.once('error', () => done()); }), stop = async () => { child.kill('SIGKILL'); await gone; rmSync(dir, { recursive: true, force: true }); }, socket = join(dir, 'dstack.sock');
  for (let i = 0; i < 40 && child.exitCode === null; i++) { if (existsSync(socket)) try { return { sealer: await dstack(socket), stop }; } catch { /* not ready yet */ } await nap(150); } await stop(); return null;
}
