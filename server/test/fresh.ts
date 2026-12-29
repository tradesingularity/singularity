// What a brand new wallet meets, as deep as it goes: launches with a first buy, buys and sells. And how close each one gets to Solana's limit of 64 steps.   node test/fresh.ts
import { Keypair, PublicKey, SystemProgram, TransactionMessage, VersionedTransaction } from '@solana/web3.js';
import { TOKEN_2022_PROGRAM_ID, TOKEN_PROGRAM_ID } from '@solana/spl-token';
import { buildLaunch, resumeLaunch } from '../src/chain/launch.ts';
import { buildTrade } from '../src/chain/trade.ts';
import { cosign } from '../src/chain/tx.ts';
import type { CoinRef } from '../src/chain/types.ts';
import { nap, startSurfnet, wallet } from './surfnet.ts';

const net = await startSurfnet(), c = net.connection, robot = await wallet(c, 5); const address = () => Keypair.generate().publicKey.toBase58(); let bad = 0; const ok = (name: string, v: unknown, more: unknown = '') => { if (!v) bad++; console.log(v ? 'ok  ' : 'BAD ', name, more); };
const go = async (base64: string, k: Keypair, keys: string[] = []) => { const tx = VersionedTransaction.deserialize(Buffer.from(base64, 'base64')); tx.sign([k]); cosign(tx, keys); const s = await c.sendTransaction(tx, { preflightCommitment: 'confirmed' }); for (let i = 0; i < 60; i++) { const r = await c.getTransaction(s, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 }); if (r) { if (r.meta!.err) throw new Error(JSON.stringify(r.meta!.err)); return tx.message.compiledInstructions.length + (r.meta!.innerInstructions ?? []).reduce((n, x) => n + x.instructions.length, 0); } await nap(150); } throw new Error('lost'); };
/** the worst a robot can do: a little money on every address in the table that doesn't exist yet, so making it takes two more steps */
const dust = async (table: string) => { const all = (await c.getAddressLookupTable(new PublicKey(table))).value!.state.addresses, infos = await c.getMultipleAccountsInfo(all, 'confirmed'), empty = all.filter((_, i) => !infos[i]), { blockhash } = await c.getLatestBlockhash(); const tx = new VersionedTransaction(new TransactionMessage({ payerKey: robot.publicKey, recentBlockhash: blockhash, instructions: empty.map(k => SystemProgram.transfer({ fromPubkey: robot.publicKey, toPubkey: k, lamports: 900_000 })) }).compileToV0Message()); await go(Buffer.from(tx.serialize()).toString('base64'), robot); return empty.length; };
try {
  const route: CoinRef[] = [];
  for (const [i, first] of ['0', '0.4', '0.4', '0.4'].entries()) {
    const k = await wallet(c, 10), l = await buildLaunch(c, { payer: k.publicKey.toBase58(), name: 'N'.repeat(32), ticker: 'T'.repeat(11), uri: `https://example.com/${'u'.repeat(80)}`, parent: route.at(-1) ?? null, route: [...route], firstBuySol: first, mission: route.length ? 'é'.repeat(119) + '!' : '', keeper: route.length ? address() : null });
    const early: number[] = []; for (const t of l.transactions.slice(0, -1)) early.push(await go(t, k, l.keys)); const dusted = await dust(l.coin.table!); await nap(1300); const steps = await go(l.transactions.at(-1)!, k, l.keys), left = (await Promise.all([TOKEN_PROGRAM_ID, TOKEN_2022_PROGRAM_ID].map(programId => c.getParsedTokenAccountsByOwner(k.publicKey, { programId }, 'confirmed')))).reduce((n, x) => n + x.value.length, 0);
    ok(`new wallet launches ${i + 1} deep, first buy ${first}`, Math.max(...early, steps) <= 64, `${[...early, steps].join(', ')} of 64 steps with dust on ${dusted} addresses, ${left} accounts left`); route.push(l.coin);
  }
  for (let d = 1; d <= 4; d++) { const k = await wallet(c, 10), way = route.slice(0, d), payer = k.publicKey.toBase58(), b = await buildTrade(c, { payer, route: way, side: 'buy', amount: '500000000', slippageBps: 500 }), up = await go(b.transaction, k), s = await buildTrade(c, { payer, route: way, side: 'sell', amount: b.out, slippageBps: 500 }), down = await go(s.transaction, k); ok(`new wallet buys and sells ${d} deep`, up <= 64 && down <= 64, `${up} and ${down} steps`); }
  const k = await wallet(c, 10), payer = k.publicKey.toBase58(), place = { payer, parent: route[2], route: route.slice(0, 3), firstBuySol: '0.3', keeper: address() }, h = await buildLaunch(c, { ...place, name: 'Half', ticker: 'HALF', uri: 'https://example.com/h' }); await go(h.transactions[0], k, h.keys);
  const again = await resumeLaunch(c, { ...place, mint: h.coin.mint }); for (const t of again.transactions.slice(0, -1)) await go(t, k); await nap(1300); ok('a launch that stopped halfway is finished with its first buy', (await go(again.transactions.at(-1)!, k, again.keys)) <= 64);
} catch (x) { ok('stopped', false, String((x as Error).message).slice(0, 500)); } finally { await net.stop(); }
console.log(bad ? `${bad} broken` : 'everything works'); process.exit(bad ? 1 : 0);
