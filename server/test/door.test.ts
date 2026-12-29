// Hermes in a container of its own: the only way out (forward.ts) and the only way in (mind/door.py). Run: npm test
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingHttpHeaders } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { Keypair } from '@solana/web3.js';
import { MOST_QUESTION, MOST_WORDS, startForward } from '../src/keeper/forward.ts';
import { hermes } from '../src/keeper/hermes.ts';
import type { Facts } from '../src/keeper/mind.ts';
import { TOOLS } from '../src/keeper/tools.ts';

type Any = any; // eslint-disable-line
const KEY = 'sk-secret-1234567890', ends: (() => unknown)[] = []; after(async () => { for (const end of ends.reverse()) await end(); });
const nap = (ms: number) => new Promise(done => setTimeout(done, ms)), coin = Keypair.generate().publicKey.toBase58();

// ---------------------------------------------------------------- the only way out
let heard: { path?: string; headers: IncomingHttpHeaders; body: Any }[] = [], how = 'fine';
const company = createServer(async (req, res) => {
  let t = ''; for await (const c of req) t += c; heard.push({ path: req.url, headers: req.headers, body: JSON.parse(t) });
  if (how === 'angry') { res.writeHead(401, { 'x-key': KEY }); return res.end(`Wrong key: ${KEY}`); } if (how === 'elsewhere') { res.writeHead(307, { location: 'http://127.0.0.1:9/' }); return res.end(); } if (how === 'slow') return;
  if (how === 'endless') { res.writeHead(200, { 'content-type': 'text/event-stream' }); const more = () => { if (res.destroyed) return; if (res.write('x'.repeat(200_000))) setImmediate(more); else res.once('drain', more); }; return more(); }
  res.writeHead(200, { 'content-type': 'application/json', 'x-key': KEY, 'set-cookie': 'a=b' }); res.end('{"choices":[]}');
}); await new Promise<void>(done => company.listen(0, '127.0.0.1', done)); ends.push(() => { company.closeAllConnections(); company.close(); });
const url = `http://127.0.0.1:${(company.address() as { port: number }).port}/v1`, out = await startForward({ url, model: 'good/model', key: KEY, port: 0, seconds: 1, most: 1000 }); ends.push(out.stop);
const ask = async (body: unknown, path = '/v1/chat/completions', method = 'POST', port = out.port) => { const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { authorization: 'Bearer none', cookie: 'c=d' }, ...(method === 'POST' && { body: typeof body === 'string' ? body : JSON.stringify(body) }) }), text = await r.text(); assert.ok(!`${text}${JSON.stringify([...r.headers])}`.includes(KEY), 'the key never comes back'); return { status: r.status, text }; };
const good = { model: 'good/model', messages: [{ role: 'user', content: 'Hi' }], stream: false }, quiet = async (f: () => Promise<void>) => { const was = console.error, lines: string[] = []; console.error = (...a) => { lines.push(a.join(' ')); }; try { await f(); } finally { console.error = was; } assert.ok(!lines.join().includes(KEY), 'the key is in no log'); };

test('a question to the one model goes through, and gets the key on the way', async () => {
  heard = []; const r = await ask({ ...good, n: 50, user: 'x', max_tokens: 1e9 }); assert.equal(r.status, 200); assert.equal(r.text, '{"choices":[]}'); const [h] = heard; assert.equal(h.path, '/v1/chat/completions'); assert.equal(h.headers.authorization, `Bearer ${KEY}`); assert.equal(h.headers.cookie, undefined);
  assert.deepEqual(h.body, { model: 'good/model', messages: good.messages, stream: false, max_tokens: MOST_WORDS }, 'only known fields, and a limit for the answer'); await ask({ ...good, max_completion_tokens: 420 }); assert.equal(heard[1].body.max_tokens, 420);
});
test('nothing else goes through', async () => {
  heard = []; for (const p of ['/', '/v1/models', '/v1/chat/completions/', '/v1/chat/completions?x=1', '/v1/../v1/files', '//evil.example/v1/chat/completions']) assert.equal((await ask(good, p)).status, 404, p); assert.equal((await ask(good, undefined, 'GET')).status, 404);
  assert.equal((await ask({ ...good, model: 'dear/model' })).status, 403); assert.equal((await ask({ messages: [] })).status, 403); for (const b of ['', 'hello', 'null', '[]', '{"model":"good/model"}']) assert.equal((await ask(b)).status, 400, b); assert.equal(heard.length, 0);
});
test('too long, too many and too slow', async () => {
  heard = []; const big = await ask({ ...good, messages: [{ role: 'user', content: 'x'.repeat(MOST_QUESTION) }] }).catch(() => ({ status: 413 })); assert.equal(big.status, 413); assert.equal(heard.length, 0);
  const few = await startForward({ url, model: 'good/model', key: KEY, port: 0, most: 2 }); ends.push(few.stop); const all = []; for (let i = 0; i < 4; i++) all.push((await ask(good, undefined, undefined, few.port)).status); assert.deepEqual(all, [200, 200, 429, 429]);
  await quiet(async () => { how = 'slow'; const t = Date.now(); assert.equal((await ask(good)).status, 502); assert.ok(Date.now() - t < 3000); how = 'endless'; await assert.rejects(ask({ ...good, stream: true })); how = 'fine'; });
});
test('an error of the company says nothing about the key, and nobody sends the key somewhere else', async () => { await quiet(async () => { how = 'angry'; const r = await ask(good); assert.equal(r.status, 400); assert.match(r.text, /answered with 401/); how = 'elsewhere'; assert.equal((await ask(good)).status, 502); how = 'fine'; }); });

// ---------------------------------------------------------------- the only way in
const dir = mkdtempSync(join(tmpdir(), 'singularity-door-')), worker = join(dir, 'worker.py'), HOMES = join(dir, 'minds'), DOOR = join(import.meta.dirname, '../../mind/door.py');
writeFileSync(worker, `import json, os, subprocess, sys, time
job = json.loads(sys.stdin.readline()); do = job['facts'].get('do')
say = lambda v: print('noise\\n@@' + json.dumps(v), flush=True)
if do == 'hang':
    kid = subprocess.Popen(['/bin/sleep', '60']); open('kid', 'w').write(str(kid.pid)); time.sleep(60)
elif do == 'die': print('it broke', file=sys.stderr); sys.exit(3)
elif do == 'silent': print('no answer here')
elif do == 'long': print('x' * 200000); say([])
elif do == 'broken': print('@@[{')
else: say([{'name': 'wait', 'args': {'why': 'ok'}, 'home': os.getcwd(), 'env': sorted(os.environ), 'job': job}])
`);
const start = async (more: Record<string, string> = {}) => {
  const p = spawn('python3', [DOOR], { env: { PATH: process.env.PATH!, PORT: '0', HOMES, WORKER: worker, MODEL_URL: 'http://keeper:4732/v1', GRACE: '0.3', ...more } }); let text = ''; ends.push(() => { p.kill('SIGKILL'); }); const gone = new Promise<string>(done => p.once('close', () => done(text)));
  const port = await new Promise<number>(done => { const on = (d: Buffer) => { text += d; const m = /on port (\d+)/.exec(text); if (m) done(+m[1]); }; p.stdout.on('data', on); p.stderr.on('data', on); void gone.then(() => done(0)); }); return { port, gone, at: `http://127.0.0.1:${port}` };
};
const door = await start(), job = (more: object = {}, facts: object = {}) => ({ coin, job: { facts, tools: [], truth: {}, model: 'good/model', seconds: 5, url: 'http://evil.example/v1', ...more } });
const knock = async (body: unknown, path = '/think', at = door.at) => { const r = await fetch(at + path, { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body) }); return { status: r.status, ...(await r.json() as Any) }; };

test('one job goes in, and what the worker wrote down comes back', async () => {
  const r = await knock(job({ think: true })), [c] = r.calls; assert.equal(r.status, 200); assert.equal(c.name, 'wait'); assert.ok(c.home.endsWith(`/minds/${coin}`), 'every coin has a memory of its own'); assert.equal(c.job.url, 'http://keeper:4732/v1', 'a job cannot name another model server'); assert.ok(!('key' in c.job)); assert.equal(c.job.think, true);
  assert.deepEqual(c.env.filter((k: string) => !/^(__CF|LC_CTYPE)/.test(k)), ['HERMES_HOME', 'HOME', 'LANG', 'OTEL_SDK_DISABLED', 'PATH', 'PYTHONDONTWRITEBYTECODE', 'PYTHONSAFEPATH', 'TMPDIR'], 'nothing of the surroundings goes along');
});
test('at the deadline it ends, with everything it started', async () => {
  const t = Date.now(), r = await knock(job({ seconds: 0.7 }, { do: 'hang' })); assert.equal(r.status, 504); assert.ok(Date.now() - t < 4000, `${Date.now() - t} ms`); await nap(200); const kid = +readFileSync(join(HOMES, coin, 'kid'), 'utf8'); assert.throws(() => process.kill(kid, 0), /ESRCH/); assert.equal((await knock(job())).status, 200, 'and the next thought works');
});
test('a wrong job is refused', async () => {
  for (const b of ['', 'null', '[]', '{}', { coin }, { ...job(), coin: '../../etc' }, { ...job(), coin: `${coin}/..` }, { ...job(), coin: 5 }, job({ facts: 1 }), job({ tools: {} }), job({ truth: null }), job({ model: null }), job({ seconds: 0 }), job({ seconds: 301 }), job({ seconds: true }), job({ seconds: '5' }), job({ key: 'sk-1' })]) assert.equal((await knock(b)).status, 400, JSON.stringify(b).slice(0, 90));
  assert.equal((await knock(job(), '/other')).status, 404); assert.equal((await fetch(`${door.at}/health`)).status, 200); assert.equal((await fetch(`${door.at}/think`)).status, 404); assert.equal((await knock('x'.repeat(400_001)).catch(() => ({ status: 413 }))).status, 413);
});
test('a worker that breaks, is silent or talks without end is no answer', async () => { for (const d of ['die', 'silent', 'long', 'broken']) assert.equal((await knock(job({}, { do: d }))).status, 502, d); });
test('one thought at a time', async () => { const a = knock(job({ seconds: 2 }, { do: 'hang' })); await nap(300); assert.equal((await knock(job())).status, 503); assert.equal((await a).status, 504); });
test('the door does not open where a key is', async () => { const d = await start({ MIND_KEY: 'sk-1' }); assert.match(await d.gone, /There is a key in here/); });

test('the keeper thinks through the door, and never hands over the key', async () => {
  const facts = { coin: { ticker: 'EMBER', paired: 'SNGL' }, incharge: 'you', how: 'ascension', slices: 9, averageUsd: 12_000, takeoverUsd: 50_000, hoursSinceTakeover: 0, day: { trades: 4, holders: 3 }, wallet: { sol: 0.1, parentCoins: 0, waitingFeesSol: 0.5 }, fees: { human: 40, ai: 40, singularity: 20 }, thoughtsLeft: 9, lastLines: [], quoted: { name: 'Ember', description: '', mission: '', questions: [] } } as Facts;
  assert.throws(() => hermes({ url, door: door.at, key: KEY, model: 'good/model', homes: dir }), /key/); const mind = hermes({ url, door: door.at, model: 'good/model', homes: '/nowhere', seconds: 5 }), calls = (await mind.ask(facts, TOOLS, AbortSignal.timeout(9000), coin)) as Any[]; assert.equal(calls[0].name, 'wait'); assert.equal(calls[0].job.facts.coin.ticker, 'EMBER'); assert.equal(calls[0].job.tools.length, TOOLS.length); assert.ok(calls[0].job.truth.never);
  await quiet(async () => { await assert.rejects(mind.ask({ ...facts, do: 'die' } as Facts, TOOLS, AbortSignal.timeout(9000), coin), /without an answer/); await assert.rejects(mind.ask({ ...facts, do: 'hang' } as Facts, TOOLS, AbortSignal.timeout(400), coin)); });
});
