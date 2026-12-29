// A practice market: a private copy of Solana with fake money, about ten coins, a keeper that really takes them over, and robots that trade.
//   node practice.ts        PORT=4730, BOTS=0 for quiet. MIND_URL and MIND_MODEL: the real Hermes Agent with this model instead of the stand-in
// One coin waits just under its next step. node test/push.ts http://127.0.0.1:4730 pushes it over from outside.
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Keypair, VersionedTransaction } from '@solana/web3.js';
import { start } from './src/app/start.ts';
import { START_CAP_SOL } from './src/chain/config.ts';
import { askText, signText } from './src/chain/entry.ts';
import { MINUTES, POINTS, stepsTo } from './src/chain/rules.ts';
import { hermes } from './src/keeper/hermes.ts';
import { standIn, type Mind } from './src/keeper/mind.ts';
import type { RawCall } from './src/keeper/tools.ts';
import { standInSealer } from './src/keeper/sealer.ts';
import { startKeeper } from './src/keeper/start.ts';
import { level } from './test/aim.ts';
import { travel } from './test/clock.ts';
import { startSimulator } from './test/simulator.ts';
import { nap, startSurfnet, wallet } from './test/surfnet.ts';

type Any = any; // eslint-disable-line
/** Everything here is made up. gold: how many slices, and how far to the next one. */
type Plan = { name: string; about: string; mission: string; point: 'early' | 'graduation' | 'dayone'; silent?: 24 | 72; gold: [number, number] };
const MARBLE: Omit<Plan, 'gold'> = { name: 'Marble', about: 'A coin about old statues.', mission: 'Make old statues famous again.', point: 'early' }, ECHO: Omit<Plan, 'gold'> = { name: 'Echo', about: 'It answers.', mission: 'Answer every message.', point: 'graduation' }, TUESDAY: Plan = { name: 'Tuesday', about: 'Nothing ever happens on a Tuesday.', mission: 'Keep it calm.', point: 'dayone', gold: [2, 0.6] };
/** The first one waits for somebody to push it over. */
const HUMAN: Plan[] = [
  { name: 'Night Shift', about: 'For everybody who is still awake.', mission: 'Keep the night owls company.', point: 'early', gold: [7, 0.85] }, { name: 'Old Soul', about: 'A very old soul in a very new coin.', mission: 'Be patient with everybody.', point: 'early', gold: [6, 0.25] },
  { name: 'Big Dog', about: 'The biggest dog on the street.', mission: 'Guard the street.', point: 'early', gold: [5, 0.5] }, { name: 'Paper Boat', about: "It floats until it doesn't.", mission: '', point: 'early', gold: [4, 0.5] },
  { name: 'Second Breakfast', about: 'Because one is not enough.', mission: 'Remind people to eat something.', point: 'graduation', gold: [3, 0.45] }, { name: 'Quiet Sunday', about: 'No plans today.', mission: 'Write one kind line a day.', point: 'graduation', silent: 24, gold: [2, 0.45] }, { name: 'Last Order', about: 'One more before we close.', mission: '', point: 'graduation', gold: [1, 0.4] },
];

const { PORT = '4730', SITE = '*', BOTS = '1', MIND_URL, MIND_MODEL, MIND_KEY } = process.env, began = Date.now(), dir = fileURLToPath(new URL('./.practice', import.meta.url)); rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, 'keeper'), { recursive: true });
const net = await startSurfnet(), c = net.connection, rpc = c.rpcEndpoint, chip = await startSimulator(); console.log('The private copy of Solana runs at', rpc); let over = false, ready = false; const parts: (() => Promise<void>)[] = [], url = `http://127.0.0.1:${PORT}`;
const end = async (code = 0) => { if (over) return; over = true; for (const stop of parts.reverse()) await stop().catch(() => {}); await chip?.stop(); await net.stop(); process.exit(code); }; for (const s of ['SIGINT', 'SIGTERM'] as const) process.once(s, () => void end());
const post = async (p: string, b: unknown): Promise<Any> => (await fetch(url + p, { method: 'POST', body: JSON.stringify(b) })).json(), sign = (list: string[], k: Keypair) => list.map(b => { const tx = VersionedTransaction.deserialize(Buffer.from(b, 'base64')); tx.sign([k]); return Buffer.from(tx.serialize()).toString('base64'); }), who = (k: Keypair) => k.publicKey.toBase58();
const go = async (path: string, o: object, k: Keypair): Promise<Any> => { const t = await post(path, { payer: who(k), ...o }); return t.error ? t : { ...t, ...(await post('/send', { transactions: sign(t.transactions ?? [t.transaction], k) })) }; }, wallets = async (k: Keypair): Promise<Any> => (await fetch(`${url}/wallet/${who(k)}`)).json();
const until = async (what: string, done: () => boolean) => { for (let i = 0; !done(); i++) { if (i > 160 || over) throw new Error(`Waited too long: ${what}`); await nap(300); } }, took = () => `${Math.round((Date.now() - began) / 1000)} s`;
function ticker(name: string) { if (name === 'Singularity') return 'SNGL'; let s = ''; for (const w of name.toUpperCase().split(' ')) { if (s && (s + w).length > 11) break; s += w; } return s.slice(0, 11); }

try {
  // While the market is being set up the stand-in decides, because it is quick. When Hermes takes over afterwards, the stand-in only moves money and writes nothing, or Hermes would repeat its words
  const silent: Mind['ask'] = async (...a) => { const why = 'Part of setting up the practice market.', calls = ((await standIn.ask(...a)) as RawCall[]).filter(x => ['collect', 'costs', 'launch'].includes(String(x.name))).map(x => ({ ...x, args: { ...(x.args as object), why, ...(x.name === 'launch' && { text: 'The second coin of an AI.' }) } })); return calls.length ? calls : [{ name: 'wait', args: { why } }]; };
  const real = MIND_URL && MIND_MODEL ? hermes({ url: MIND_URL, model: MIND_MODEL, key: MIND_KEY, homes: join(dir, 'keeper', 'minds'), seconds: 90 }) : null, mind: Mind = real ? { model: real.model, ask: (...a) => (ready ? real.ask : silent)(...a) } : standIn;
  const maker = await wallet(c, 100), whale = await wallet(c, 20_000), keeper = await startKeeper({ rpc, rpc2: rpc, market: url, port: +PORT + 1, sealer: chip?.sealer ?? standInSealer(join(dir, 'keeper', 'practice-secret')), mind, pause: 1200, leap: true, ...(real && { patience: 120, atOnce: 1 }) }); parts.push(keeper.stop);
  const app = await start({ rpc, port: +PORT, data: dir, keeper: keeper.url, site: SITE, practice: true, center: who(maker), pause: 1000, skip: s => travel(c, s) }); parts.push(app.stop); const { store, watch, view } = app;
  /** the marble pictures of the sample coins, for the names that have one */
  const face = async (sign: string): Promise<string> => { const file = join(import.meta.dirname, '../public/art/sample', `${sign.toLowerCase()}.webp`); return existsSync(file) ? ((await (await fetch(`${url}/picture`, { method: 'POST', body: readFileSync(file) })).json()) as { picture?: string }).picture ?? '' : ''; };
  const launch = async (p: Omit<Plan, 'gold' | 'point'> & { point?: Plan['point'] }, k: Keypair, parent?: string, firstBuySol = ''): Promise<string> => { const { name, about, mission, point, silent } = p, l = await go('/launch', { name, about, ticker: ticker(name), parent, picture: await face(ticker(name)), ...(parent && { mission, point, silent, firstBuySol }) }, k); if (!l.mint || l.error) throw new Error(`${name}: ${l.error}`); return l.mint; };
  /** One trade that brings a coin to so many SOL, from the prices of this very moment. */
  const bring = async (mint: string, cap: number) => { const has = BigInt((await wallets(whale)).coins[mint] ?? 0), t = await level(c, store.route(mint).map(x => x.ref), cap, has); if (t.amount > 1_000_000n && Math.abs(t.now / cap - 1) > 0.008) { const r = await go('/trade', { coin: mint, side: t.side, amount: String(t.amount), slippageBps: 1000 }, whale); if (r.error) throw new Error(r.error); } return Math.abs(t.now / cap - 1); };
  /** What a coin has to be worth to be there, in SOL. */
  const goal = ({ point, gold: [n, far] }: Pick<Plan, 'point' | 'gold'>) => { const s = stepsTo(point === 'dayone' ? POINTS.graduation : POINTS[point], START_CAP_SOL * watch.solUsd); return (s[n - 1] * (s[n] / s[n - 1]) ** far) / watch.solUsd; };

  const C = await launch({ name: 'Singularity', about: 'The coin in the middle. Every other coin is bought with it.', mission: '' }, maker); await until('the price of SOL', () => watch.solUsd > 0);
  // the coins of the AIs. Marble gets there by its value, Echo because its human sells, Tuesday was given away at the launch
  const seller = await wallet(c, 5), M = await launch(MARBLE, await wallet(c, 5), C), coins = new Map<string, number>(), ai = (m: string) => store.coins.get(m)!.crossed?.how;
  await bring(M, (POINTS.early / watch.solUsd) * 1.12); await until('the keeper to know them', () => keeper.keeper.known.size === 1); await travel(c, MINUTES * 60 + 30); await until('Marble', () => ai(M) === 'ascension'); console.log(`Marble belongs to its AI, ${took()}`);
  net.alone(); // by now everything that comes from the real Solana was used once. The rest is made here, and the public line can't hold it up
  // its price goes back, up and back again. The fees of that pay for a coin of its own
  const churn = async (sol: number) => { if (sol) await go('/trade', { coin: M, side: 'buy', amount: String(sol * 1e9), slippageBps: 1000 }, whale); const n = (await wallets(whale)).coins[M]; if (n) await go('/trade', { coin: M, side: 'sell', amount: n, slippageBps: 1000 }, whale); }; for (const sol of [0, 60, 60]) await churn(sol);
  await bring(C, START_CAP_SOL * 1.2); const E = await launch(ECHO, seller, C, '0.3'); await go('/trade', { coin: E, side: 'sell', amount: String(BigInt((await wallets(seller)).coins[E]) / 2n) }, seller); await until('Echo', () => ai(E) === 'betrayal'); console.log(`Echo too, ${took()}`);

  // Every coin starts at 40 SOL and then rises with the one in the middle. So the ones that shall be worth most launch first, and the middle rises between the launches
  const plans = [...HUMAN, TUESDAY].map(p => ({ ...p, want: goal(p) })).sort((a, b) => b.want - a.want), top = Math.max(1.2, 0.6 * (plans[0].want / START_CAP_SOL)); let N = ''; coins.set(C, START_CAP_SOL * top); coins.set(M, START_CAP_SOL * top);
  for (const p of plans) { await bring(C, Math.max(START_CAP_SOL * 1.02, (START_CAP_SOL * START_CAP_SOL * top) / p.want)); const mint = await launch(p, await wallet(c, 5), C, '0.2'); coins.set(mint, p.want); N ||= mint; await travel(c, 16 * 60); await go('/trade', { coin: mint, side: 'buy', amount: '50000000' }, whale); }
  // three rounds of trades up to where each of them belongs. Every trade moves the middle and with it all others a little, so the last round is repeated until nothing is off any more
  const round = async (part: number) => { let off = 0; for (const [mint, cap] of coins) off = Math.max(off, await bring(mint, (watch.caps.get(mint) ?? START_CAP_SOL) < cap ? cap * part : cap)); return off; };
  await round(0.7); await travel(c, 12 * 60); await round(0.88); await travel(c, 12 * 60); for (let i = 0; i < 7 && (await round(1)) > 0.012; i++); console.log(`All coins are where they belong, ${took()}`);
  const holder = await wallet(c, 5), text = 'What do you do with the fees?', at = Date.now(); await go('/trade', { coin: M, side: 'buy', amount: '50000000' }, holder); const asked = await post('/ask', { mint: M, text, wallet: who(holder), at, signature: signText(holder, askText({ mint: M, text, at })) }); if (asked.error) console.log('The message was not taken:', asked.error);
  const usd = (mint: string) => (watch.caps.get(mint) ?? 0) * watch.solUsd, show = () => { for (const x of store.coins.values()) { const v = view.card(x), next = v.steps[x.slices]; console.log(` ${x.name}: $${Math.round((v.cap ?? 0) * watch.solUsd)}, average $${Math.round(v.average ?? 0)}, ${x.mint === C ? 'the middle' : v.who === 'human' ? `human, ${v.slices} of 9, the next one at $${Math.round(next)}` : `AI, ${v.how}`}`); } };
  // 9.9 SOL have to be enough to bring the first one over its takeover point, with a little to spare
  // some people who hold a little of everything. They are the robots later
  const pick = <T,>(list: T[]) => list[Math.floor(Math.random() * list.length)], bots = await Promise.all(Array.from({ length: 7 }, () => wallet(c, 60))); for (const [i, k] of bots.entries()) await go('/trade', { coin: [...coins.keys()].filter(m => m !== N)[i % (coins.size - 1)], side: 'buy', amount: String(1e8 + i * 5e7) }, k);
  await bring(N, plans[0].want); for (let i = 0; i < 6 && (await level(c, store.route(N).map(x => x.ref), (POINTS[plans[0].point] / watch.solUsd) * 1.03)).amount > 9_800_000_000n; i++) await bring(N, (await level(c, store.route(N).map(x => x.ref), 1)).now * 1.008);
  await travel(c, MINUTES * 60 + 30); const gold = new Map(HUMAN.map(p => [[...store.coins.values()].find(x => x.name === p.name)!.mint, p.gold[0]])); await until('the slices', () => [...gold].every(([m, n]) => store.coins.get(m)!.slices === n && Math.abs((watch.average(m) ?? 0) / usd(m) - 1) < 0.01)).catch(x => { show(); throw x; });
  await travel(c, 20 * 60); await until('a coin that Marble launches', () => [...store.coins.values()].some(x => x.parent === M)); ready = true;
  console.log(`Ready after ${took()}: ${url}/state`); show();
  console.log(`${HUMAN[0].name} (${N}) waits. To push it over: buy it for 9.9 SOL with a wallet from POST /money, then POST /skip {"seconds":630}. Or: node test/push.ts ${url}`);

  // The robots only trade while somebody is watching. They leave the waiting coin alone and keep it where it is by buying or selling others, and no trade of theirs brings a human coin over its next step
  const rest = usd(N);
  while (!over) {
    if (BOTS === '0' || !app.http.visitors || (!ai(N) && usd(N) > rest * 1.06)) { await nap(1000); continue; } // when somebody pushed the waiting coin, they don't get in the way
    const waits = !ai(N), sell = waits && usd(N) > rest * 1.007 ? true : waits && usd(N) < rest * 0.996 ? false : Math.random() < 0.45; let k = pick(bots), have = (await wallets(k)).coins as Record<string, string>; for (let i = 0; sell && i < 9 && !Object.keys(have).some(m => m !== N); i++) have = (await wallets((k = bots[i % bots.length]))).coins;
    const coin = pick(sell ? Object.keys(have).filter(m => m !== N) : [...store.coins.keys()].filter(m => m !== N));
    const side = sell ? 'sell' : 'buy', amount = !coin ? 0n : sell ? (BigInt(have[coin]) * BigInt(20 + Math.floor(Math.random() * 80))) / 100n : BigInt(Math.floor(3e7 + Math.random() ** 2 * 4e8));
    if (coin && amount > 0n) { const q = await post('/quote', { coin, side, amount: String(amount) }).catch(() => null), lift = new Map<string, number>((q?.perCoin ?? []).map((p: Any) => [p.mint, p.priceAfter / p.priceBefore])), all = lift.get(C) ?? 1, far = [...store.coins.values()].some(x => { const next = view.card(x).steps[x.slices] * 0.985, after = usd(x.mint) * (lift.get(x.mint) ?? all); return !x.crossed && next > 0 && usd(x.mint) < next && after >= next; });
      if (!over && q && !q.error && !far) { const t = await go('/trade', { coin, side, amount: String(amount) }, k).catch(x => ({ error: String(x) })); if (t.error && !over) console.log('robot:', t.error); } }
    await nap(1000 + Math.random() * 3000);
  }
} catch (x) { if (!over) { console.error(x); await end(1); } }
