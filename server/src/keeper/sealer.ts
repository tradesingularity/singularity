import { createHash, hkdfSync, randomBytes } from 'node:crypto';
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DstackClientV0 } from '@phala/dstack-sdk';
import { Keypair } from '@solana/web3.js';

/** Where the keys come from. The same path always gives the same key, so none is ever written down. */
export type Sealer = { sealed: 'practice' | 'phala'; /** what makes the keys, in plain words */ note: string; /** which code runs here */ code: string; key(path: string): Promise<Keypair>; /** the chip's own statement about the program, over these bytes */ quote(about: Uint8Array): Promise<string | null> };

/** The code of the keeper and of everything it uses, as one number. Anybody can work it out again from the same files. */
export function codeHash(): string {
  const h = createHash('sha256'), root = new URL('../', import.meta.url);
  for (const folder of ['chain', 'keeper']) for (const name of readdirSync(fileURLToPath(new URL(folder, root))).sort()) h.update(`${folder}/${name}\n`).update(readFileSync(fileURLToPath(new URL(`${folder}/${name}`, root))));
  return h.digest('hex');
}

/**
 * Phala's dstack. Without an address it is the real one, which only exists inside the chip. With an address it is their simulator: the same program, but its keys are public, so it counts as practice.
 * It speaks the older, frozen version of dstack on purpose: the newer one makes other keys from the same path, and a coin's wallet can never move.
 */
export async function dstack(simulator?: string): Promise<Sealer> {
  if (!simulator && process.env.DSTACK_SIMULATOR_ENDPOINT) throw new Error('DSTACK_SIMULATOR_ENDPOINT is set. The real keeper must not run on the simulator.');
  const client = new DstackClientV0(simulator), info = await client.info();
  return {
    sealed: simulator ? 'practice' : 'phala', note: simulator ? 'the simulator of Phala dstack on one computer' : 'Phala dstack', code: simulator ? codeHash() : String(info.compose_hash),
    // the simulator is an older version that does not know this kind by name yet. Its 32 secret bytes are used the same way
    key: async path => Keypair.fromSeed((simulator ? await client.getKey(path) : await client.getKey(path, '', 'ed25519')).key.slice(0, 32)),
    // the simulator only repeats somebody's old quote, which proves nothing about this program
    quote: async about => (simulator ? null : String((await client.getQuote(Buffer.from(about))).quote)),
  };
}

/** For a computer without the simulator: keys from one random secret in a file. This is practice, there is no chip. */
export function standInSealer(file: string): Sealer {
  if (!existsSync(file)) { writeFileSync(file, randomBytes(32), { mode: 0o600 }); chmodSync(file, 0o600); }
  const secret = readFileSync(file); if (secret.length !== 32) throw new Error('The practice secret is broken. Delete its file and start again.');
  return { sealed: 'practice', note: 'a practice stand-in on one computer', code: codeHash(), key: async path => Keypair.fromSeed(new Uint8Array(hkdfSync('sha256', secret, 'singularity practice', path, 32))), quote: async () => null };
}

/**
 * Phala changed its root key on 20 November 2026, and every app got other keys from the same paths. Without this the keeper would go on with new keys and could no longer reach the wallets of the coins.
 * So it remembers its own public address, and stops when that is another one. The old keys can be fetched back, see deploy/phala/README.md.
 */
export async function sameKeys(sealer: Sealer, file: string): Promise<string> {
  const now = (await sealer.key('singularity/keeper')).publicKey.toBase58(), before = existsSync(file) ? readFileSync(file, 'utf8').trim() : null;
  if (before === null) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, `${now}\n`, { mode: 0o600 }); return now; }
  if (before !== now) throw new Error(`The keys are other ones than before (${before} is now ${now}). Nothing starts, so that no coin gets a wallet from the wrong keys. See "When Phala changes its keys" in deploy/phala/README.md.`);
  return now;
}
