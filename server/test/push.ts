// Pushes the waiting coin of a practice market over, the way a visitor can: a new wallet with 10 fake SOL, one buy, and time that goes by.
//   node test/push.ts http://127.0.0.1:4730   does it on a market that is running       node test/push.ts   starts one of its own first and also watches its robots (about three minutes)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Keypair } from '@solana/web3.js';
import { counter } from './coins.ts';
import { sign, who, type Any } from './market.ts';
import { nap } from './surfnet.ts';

const { ok, end } = counter(), given = process.argv[2], url = given ?? `http://127.0.0.1:${4740 + 2 * Math.floor(Math.random() * 20)}`, get = async (p: string): Promise<Any> => (await fetch(url + p)).json(), post = async (p: string, b: unknown): Promise<Any> => (await fetch(url + p, { method: 'POST', body: JSON.stringify(b) })).json(); let text = '';
const market = given ? null : spawn(process.execPath, [fileURLToPath(new URL('../practice.ts', import.meta.url))], { env: { ...process.env, PORT: new URL(url).port, MIND_URL: '', MIND_MODEL: '' } }); market?.stdout.on('data', d => { text += d; }); market?.stderr.on('data', d => { text += d; }); const gone = market && new Promise(done => market.once('exit', done));
try {
  if (market) { for (let i = 0; i < 480 && !/Ready after/.test(text) && market.exitCode === null; i++) await nap(500); console.log(text); ok('the practice market is ready within two minutes', +(/Ready after (\d+)/.exec(text)?.[1] ?? 999) <= 120, /Ready after \d+ s/.exec(text)?.[0]); }
  const s = await get('/state'), waits = s.coins.filter((x: Any) => x.who === 'human' && x.slices === 7).sort((a: Any, b: Any) => b.average / b.point - a.average / a.point)[0], mint = waits.mint, card = async () => (await get('/state')).coins.find((x: Any) => x.mint === mint);
  if (market) {
    ok('an Ascension, a Betrayal, a Day one and a coin born from an AI', ['ascension', 'betrayal', 'dayone', 'born'].every(how => s.coins.some((x: Any) => x.how === how))); const slices = s.coins.filter((x: Any) => x.who === 'human' && x.parent).map((x: Any) => x.slices).sort().join(' '); ok('the human coins are spread over the slices', slices === '1 2 3 4 5 6 7', slices);
    const stop = new AbortController(); void fetch(`${url}/stream`, { signal: stop.signal }).then(async r => { for await (const _ of r.body!); }).catch(() => {}); const had = s.trades[0]?.at; await nap(35_000); const t = await get('/state'); ok('robots trade while somebody watches', t.trades[0].at > had && t.trades.filter((x: Any) => x.at > had).length > 3, t.trades.filter((x: Any) => x.at > had).length); await post('/skip', { seconds: 630 }); await nap(4000);
    const later = await get('/state'); ok('and bring no coin over a step', later.coins.every((x: Any) => x.how || x.slices === s.coins.find((y: Any) => y.mint === x.mint)?.slices), later.coins.map((x: Any) => x.slices).join(' ')); stop.abort();
  }
  const k = Keypair.generate(), before = await card(), money = await post('/money', { wallet: who(k) }); ok('a new wallet gets 10 fake SOL', money.sol === '10000000000'); const t = await post('/trade', { payer: who(k), coin: mint, side: 'buy', amount: '9900000000', slippageBps: 1000 }), sent = t.error ? t : await post('/send', { transactions: sign([t.transaction], k) }); ok(`it buys ${before.name} for 9.9 SOL`, sent.signature, sent.error ?? `average $${before.average}, takeover at $${before.point}`);
  await nap(1500); ok('nothing happens at once, because the average counts', (await card()).who === 'human'); const from = Date.now(); await post('/skip', { seconds: 630 }); let x = await card(); while (x.who === 'human' && Date.now() - from < 30_000) { await nap(500); x = await card(); } ok('ten minutes later it belongs to its AI', x.how === 'ascension' && x.slices === 9, `$${x.crossed?.usd}, seen after ${((Date.now() - from) / 1000).toFixed(1)} s`);
} catch (x) { ok('stopped', false, x); console.log(text.slice(-2000)); } finally { if (market) { market.kill('SIGTERM'); await Promise.race([gone, nap(10_000)]); if (market.exitCode === null) market.kill('SIGKILL'); } }
process.exit(end());
