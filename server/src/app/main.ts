// The server for real money. Its settings come from the environment, no keys except the one inside RPC_URL. For fake money there is practice.ts.
// REHEARSAL=yes starts the very same program on a private copy of Solana, and on nothing else (test/rehearsal.ts).
import { isCopy } from '../chain/net.ts';
import { start } from './start.ts';

const { RPC_URL, WS_URL, PORT = '4730', HOST, DATA_DIR = './data', PUBLIC_URL, SITE, KEEPER, CENTER_WALLET, PROXIES = '1', PAUSE = '2000', REST = '25000', GO_LIVE, REHEARSAL, FRONT_KEY } = process.env;
const copy = REHEARSAL === 'yes' && !!RPC_URL && (await isCopy(RPC_URL));
if (GO_LIVE !== 'yes' && !copy) { console.error('This uses real money. It only starts with GO_LIVE=yes.'); process.exit(1); }
if (!RPC_URL || !PUBLIC_URL || !SITE || !CENTER_WALLET || !KEEPER) { console.error('RPC_URL, PUBLIC_URL (this server), SITE (the website), KEEPER (where the keeper answers) and CENTER_WALLET (the address that opens the center) must be set.'); process.exit(1); }
const app = await start({ rpc: RPC_URL, ws: WS_URL, port: +PORT, host: HOST, data: DATA_DIR, url: PUBLIC_URL, site: SITE, keeper: KEEPER, center: CENTER_WALLET, proxies: +PROXIES, front: FRONT_KEY, pause: +PAUSE, rest: +REST });
console.log(`Running on port ${PORT}, ${app.store.coins.size} coins`); for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void app.stop().then(() => process.exit(0)));
