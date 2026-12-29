// The keeper. For real money it only starts inside Phala's chip, with GO_LIVE=yes. REHEARSAL=yes starts the very same program on a private copy of Solana, and on nothing else.
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { PRACTICE_WALLET, SINGULARITY_WALLET } from '../chain/config.ts';
import { isCopy } from '../chain/net.ts';
import { startForward } from './forward.ts';
import { hermes } from './hermes.ts';
import { standIn } from './mind.ts';
import { dstack, sameKeys, standInSealer } from './sealer.ts';
import { startKeeper } from './start.ts';

const { RPC_URL, RPC_URL_2, MARKET, PAGES, PORT = '4731', HOST, MIND_URL, MIND_MODEL, MIND_KEY, MIND_THINK, MIND_FENCED, MIND_DOOR, MIND_BACK, MIND_AT_ONCE = '1', PATIENCE = '120', PAUSE = '10000', DATA_DIR = './data', SIMULATOR, LEAP, GO_LIVE, REHEARSAL, FRONT_KEY } = process.env, stop = (why: string): never => { console.error(why); process.exit(1); };
if (!RPC_URL || !RPC_URL_2 || !MARKET) stop('RPC_URL, RPC_URL_2 (a second Solana connection) and MARKET (the market server) must be set.');
const copy = REHEARSAL === 'yes' && (await isCopy(RPC_URL!)) && (await isCopy(RPC_URL_2!));
if (!copy && GO_LIVE !== 'yes') stop('This uses real money. It only starts with GO_LIVE=yes.');
if (!copy && SINGULARITY_WALLET.toBase58() === PRACTICE_WALLET) stop('SINGULARITY_WALLET in src/chain/config.ts is still the practice address, and everybody can take money from it. Put your own public address there first.');
if (!copy && !PAGES) stop('PAGES must be the address of the market server that everybody uses. It is how the keeper knows whether people could reach it.');
if (!copy && new URL(RPC_URL!).hostname === new URL(RPC_URL_2!).hostname) stop('The two Solana connections must be from two different companies.');
if (!copy && (!MIND_URL || !MIND_MODEL)) stop('MIND_URL and MIND_MODEL (the model that Hermes Agent thinks with) must be set.');
if (MIND_DOOR && (!MIND_URL || !MIND_MODEL || !MIND_BACK)) stop('With MIND_DOOR (the container of Hermes) also MIND_URL, MIND_MODEL and MIND_BACK (how that container reaches our forwarder, up to /v1) must be set.');
if (copy) mkdirSync(DATA_DIR, { recursive: true });
const sealer = !copy ? await dstack() : SIMULATOR ? await dstack(SIMULATOR) : standInSealer(join(DATA_DIR, 'practice-secret')); await sameKeys(sealer, join(DATA_DIR, 'address')).catch((x: Error) => stop(x.message));
// Hermes in a container of its own: it asks the model through this program, which adds the key
const way = MIND_DOOR ? await startForward({ url: MIND_URL!, model: MIND_MODEL!, key: MIND_KEY, port: Number(new URL(MIND_BACK!).port), host: HOST, seconds: +PATIENCE }) : null;
const k = await startKeeper({ rpc: RPC_URL!, rpc2: RPC_URL_2!, market: MARKET!, pages: PAGES, port: +PORT, host: HOST, front: FRONT_KEY, sealer, mind: MIND_URL && MIND_MODEL ? hermes({ url: MIND_DOOR ? MIND_BACK! : MIND_URL, door: MIND_DOOR, model: MIND_MODEL, key: MIND_DOOR ? undefined : MIND_KEY, homes: join(DATA_DIR, 'minds'), seconds: +PATIENCE - 20, think: MIND_THINK === 'yes', fenced: MIND_FENCED === 'yes', atOnce: +MIND_AT_ONCE }) : standIn, atOnce: MIND_URL ? +MIND_AT_ONCE : undefined, patience: +PATIENCE, pause: +PAUSE, leap: copy && LEAP === 'yes' });
console.log(`The keeper runs on port ${PORT}`); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void Promise.all([k.stop(), way?.stop()]).then(() => process.exit(0)));
