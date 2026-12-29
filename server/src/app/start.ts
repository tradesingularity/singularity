import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Connection } from '@solana/web3.js';
import { isLocal } from '../chain/net.ts';
import { Door } from './door.ts';
import { Http } from './http.ts';
import { Store } from './store.ts';
import { View } from './view.ts';
import { Watch } from './watch.ts';

export type Settings = { rpc: string; ws?: string; port: number; data: string; /** where the keeper answers */ keeper: string; url?: string; site?: string; pause?: number; /** how much longer to wait between two looks at the market while no page is open */ rest?: number; /** fake money: only for a private copy of Solana that this program started itself */ practice?: boolean; center?: string; proxies?: number; front?: string; host?: string; /** the practice market can let time pass */ skip?: (seconds: number) => Promise<void> };

/** Puts the parts of the market together. Used by the real program, the practice market and the tests. The keeper is a program of its own. */
export async function start(s: Settings) {
  if (s.practice && !isLocal(s.rpc)) throw new Error('A practice market needs its own private copy of Solana.');
  mkdirSync(s.data, { recursive: true });
  const connection = new Connection(s.rpc, { commitment: 'confirmed', wsEndpoint: s.ws }), store = new Store(join(s.data, 'singularity.db')), door = new Door(s.keeper), url = s.url ?? `http://localhost:${s.port}`, fake = !!s.practice;
  let http: Http | null = null; const watch = new Watch(connection, store, door, (kind, data) => http?.hear(kind, data), s.pause, () => (http?.visitors ? 0 : s.rest ?? 0)), view = new View({ connection, store, watch, door, url, fake });
  http = new Http({ skip: fake ? s.skip : undefined, connection, store, watch, view, door, data: s.data, url, site: s.site ?? '*', fake, center: s.center, proxies: s.proxies, front: s.front });
  await new Promise<void>((done, fail) => { http.server.once('error', fail); http.server.listen(s.port, s.host ?? '127.0.0.1', done); }); const running = watch.run();
  return { connection, store, watch, view, http, stop: async () => { watch.stop(); http.stop(); await running; store.close(); } };
}
