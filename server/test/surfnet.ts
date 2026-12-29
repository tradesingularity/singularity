import { spawn } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer as createHttp } from 'node:http';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Connection, Keypair, VersionedTransaction } from '@solana/web3.js';
import type { VersionedTransactionResponse } from '@solana/web3.js';

/** publicnode.com refuses more than 10 accounts per request, a launch needs about 30. */
const SOURCE = 'https://api.mainnet-beta.solana.com';
export const nap = (ms: number) => new Promise(done => setTimeout(done, ms));

export const freePort = () => new Promise<number>((done, fail) => {
  const server = createServer();
  server.once('error', fail);
  server.listen(0, '127.0.0.1', () => { const { port } = server.address() as { port: number }; server.close(() => done(port)); });
});

/** Solana has numbers that JavaScript would round. They stay exactly as they were written. */
const exact = (_: string, value: unknown, at?: { source?: string }) => (typeof value === 'number' && !Number.isSafeInteger(value) && at?.source ? (JSON as unknown as { rawJSON(text: string): unknown }).rawJSON(at.source) : value);
/** The free public line takes about 40 questions in 10 seconds and then wants a pause of 10. Surfpool asks about the same accounts over and over, so this remembers every answer and passes on only what is new. */
async function memory() {
  const known = new Map<string, unknown>(), count = { asked: 0, passed: 0, refused: 0 }; let context: unknown = { slot: 1 }, alone = false;
  const server = createHttp(async (request, response) => {
    const answer = (status: number, body: string, pause?: string | null) => { response.writeHead(status, { 'content-type': 'application/json', ...(pause ? { 'retry-after': pause } : {}) }); response.end(body); };
    try {
      let body = ''; for await (const chunk of request) body += chunk; count.asked++;
      const question = JSON.parse(body), { id, method, params } = question, many = method === 'getMultipleAccounts', keys: string[] | null = many ? params[0] : method === 'getAccountInfo' ? [params[0]] : null;
      const name = (key: string) => `${key} ${params[1]?.encoding} ${JSON.stringify(params[1]?.dataSlice ?? null)}`, fresh = keys?.filter(key => !known.has(name(key)));
      // everything the tests trade was made here, so the public network has no history of it
      if (method === 'getSignaturesForAddress') return answer(200, JSON.stringify({ jsonrpc: '2.0', id, result: [] })); if (method === 'getTokenAccountsByOwner') return answer(200, JSON.stringify({ jsonrpc: '2.0', id, result: { context, value: [] } }));
      if (alone && fresh) fresh.forEach(key => known.set(name(key), null));
      else if (!fresh || fresh.length) {
        count.passed++; const reply = await fetch(SOURCE, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(many ? { ...question, params: [fresh, ...params.slice(1)] } : question) }), text = await reply.text();
        if (reply.status === 429) { count.refused++; console.log('The public Solana line wants a pause of 10 seconds.'); } if (!fresh || !reply.ok) return answer(reply.status, text, reply.headers.get('retry-after'));
        const { result } = JSON.parse(text, exact); if (!result) return answer(200, text); context = result.context; fresh.forEach((key, i) => { const value = many ? result.value[i] : result.value; known.set(name(key), value); });
      }
      const values = keys!.map(key => known.get(name(key))); answer(200, JSON.stringify({ jsonrpc: '2.0', id, result: { context, value: many ? values : values[0] } }));
    } catch (error) { console.log('The public Solana line did not answer:', String((error as Error).cause ?? error)); answer(502, JSON.stringify({ error: String(error) })); }
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done));
  /** From now on every address it has not seen is a new one, made here. So it answers for itself, and the public line can't hold anything up. */
  return { alone: () => { alone = true; }, url: `http://127.0.0.1:${(server.address() as { port: number }).port}`, count, stop: () => { server.close(); server.closeAllConnections(); } };
}

/** A private copy of Solana on this computer. It reads Raydium's programs from the public network and never sends anything there. */
export async function startSurfnet() {
  const line = await memory(), port = await freePort(), ws = await freePort(), dir = mkdtempSync(join(tmpdir(), 'singularity-surfnet-'));
  const child = spawn('surfpool', ['start', '--port', `${port}`, '--ws-port', `${ws}`, '--tpu-quic-port', '0', '--rpc-url', line.url, '--no-tui', '--no-studio', '--no-deploy', '--yes'], { cwd: dir, stdio: 'ignore' });
  const gone = new Promise<void>(done => child.once('exit', () => done()));
  const stop = async () => { child.kill('SIGINT'); await Promise.race([gone, nap(5000)]); if (child.exitCode === null && child.signalCode === null) { child.kill('SIGKILL'); await gone; } line.stop(); rmSync(dir, { recursive: true, force: true }); };
  const connection = new Connection(`http://127.0.0.1:${port}`, { commitment: 'confirmed', wsEndpoint: `ws://127.0.0.1:${ws}` });
  for (let i = 0; ; i++) {
    try { await connection.getLatestBlockhash(); break; } catch (error) { if (i > 60 || child.exitCode !== null) { await stop(); throw error; } await nap(500); }
  }
  return { connection, stop, pid: child.pid, count: line.count, alone: line.alone };
}

/** The public network sometimes answers "too many requests" while surfpool fetches an account. */
export async function patiently<T>(work: () => Promise<T>): Promise<T> {
  for (let i = 0; ; i++) {
    try { return await work(); } catch (error) { if (i >= 5 || !/429|too many|timed? ?out|fetch failed/i.test(String(error))) throw error; await nap(2000 * (i + 1)); }
  }
}

export async function wallet(connection: Connection, sol: number): Promise<Keypair> {
  const pair = Keypair.generate();
  if (sol) {
    await connection.requestAirdrop(pair.publicKey, sol * 1e9);
    while (!(await connection.getBalance(pair.publicKey))) await nap(200);
  }
  return pair;
}

export type Receipt = { signature: string; bytes: number; units: number; error: unknown; logs: string[]; tx: VersionedTransactionResponse };

/** What a wallet does: sign last, send, wait. */
export async function send(connection: Connection, base64: string, signer: Keypair): Promise<Receipt> {
  const tx = VersionedTransaction.deserialize(Buffer.from(base64, 'base64'));
  tx.sign([signer]);
  const raw = tx.serialize(), signature = await patiently(() => connection.sendRawTransaction(raw, { skipPreflight: true }));
  for (let i = 0; i < 150; i++) {
    const done = await connection.getTransaction(signature, { commitment: 'confirmed', maxSupportedTransactionVersion: 0 });
    if (done?.meta) return { signature, bytes: raw.length, units: done.meta.computeUnitsConsumed ?? 0, error: done.meta.err, logs: done.meta.logMessages ?? [], tx: done };
    await nap(200);
  }
  throw new Error(`Never confirmed: ${signature}`);
}
