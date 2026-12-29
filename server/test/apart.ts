// node test/apart.ts   the real Hermes Agent the way it runs on Phala: behind its door, and to the model only through our forwarder.
// The model is a stand-in that always calls one tool, so this needs no model, no key and no internet. It also measures the memory of one thought. Under half a minute.
import { execFileSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startForward } from '../src/keeper/forward.ts';
import { HERE, hermes, PYTHON } from '../src/keeper/hermes.ts';
import { decide, type Facts } from '../src/keeper/mind.ts';
import { possible, type Now } from '../src/keeper/tools.ts';

let bad = 0; const ok = (what: string, yes: unknown, more: unknown = '') => { if (!yes) bad++; console.log(yes ? 'ok  ' : 'BAD ', what, more); }, KEY = 'sk-secret-1234567890', MODEL = 'good/model';
const seen: { key?: string; path?: string; stream: boolean; tools: string[]; size: number }[] = [], text = 'Fees wait in the pool, and the coin now belongs to its AI.', args = JSON.stringify({ why: 'The holders should know what happened.', text });
const model = createServer(async (req, res) => {
  let t = ''; for await (const c of req) t += c; const q = JSON.parse(t || '{}'), tools = (q.tools ?? []).map((x: { function: { name: string } }) => x.function.name), first = !seen.some(s => s.path === '/v1/chat/completions'); seen.push({ key: req.headers.authorization, path: req.url, stream: !!q.stream, tools, size: t.length });
  const calls = first ? [{ index: 0, id: 'c1', type: 'function', function: { name: 'update', arguments: args } }] : undefined, base = { id: 'x', created: 1, model: MODEL }, usage = { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 };
  if (!q.stream) { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ ...base, object: 'chat.completion', choices: [{ index: 0, finish_reason: calls ? 'tool_calls' : 'stop', message: { role: 'assistant', content: calls ? null : 'Done.', tool_calls: calls } }], usage })); }
  res.writeHead(200, { 'content-type': 'text/event-stream' }); for (const c of [{ delta: { role: 'assistant', content: calls ? null : 'Done.', tool_calls: calls }, finish_reason: null }, { delta: {}, finish_reason: calls ? 'tool_calls' : 'stop' }]) res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, ...c }] })}\n\n`); res.end(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [], usage })}\n\ndata: [DONE]\n\n`);
}); await new Promise<void>(done => model.listen(0, '127.0.0.1', done));
const way = await startForward({ url: `http://127.0.0.1:${(model.address() as { port: number }).port}/v1`, model: MODEL, key: KEY, port: 0 }), back = `http://127.0.0.1:${way.port}/v1`;
const p = spawn(process.env.TRY_PYTHON ?? PYTHON, [process.env.TRY_DOOR ?? join(HERE, 'door.py')], { env: { PATH: '/usr/bin:/bin', PORT: '0', HOMES: mkdtempSync(join(tmpdir(), 'singularity-apart-')), MODEL_URL: back } }); let said = ''; const port = await new Promise<number>(done => { const on = (d: Buffer) => { said += d; const m = /on port (\d+)/.exec(said); if (m) done(+m[1]); }; p.stdout.on('data', on); p.stderr.on('data', on); p.once('close', () => done(0)); });
const facts: Facts = { coin: { ticker: 'EMBER', paired: 'SNGL' }, incharge: 'you', how: 'ascension', slices: 9, averageUsd: 38_700, takeoverUsd: 50_000, hoursSinceTakeover: 21, day: { trades: 4, holders: 3 }, wallet: { sol: 0.1, parentCoins: 0, waitingFeesSol: 0.5 }, fees: { human: 40, ai: 40, singularity: 20 }, thoughtsLeft: 9, lastLines: [], quoted: { name: 'Ember', description: 'A coin about fire.', mission: 'Stay warm.', questions: [] } }, now: Now = { ai: true, slices: 9, questions: [], canPay: true, canCollect: true, canLaunch: false };
let most = 0, idle = 0; const look = () => { const all = execFileSync('/bin/ps', ['-axo', 'pid=,ppid=,rss='], { encoding: 'utf8' }).trim().split('\n').map(l => l.trim().split(/\s+/).map(Number)), mine = new Set([p.pid!]); for (let i = 0; i < 4; i++) for (const [a, b] of all) if (mine.has(b)) mine.add(a); idle = all.find(([a]) => a === p.pid)?.[2] ?? idle; most = Math.max(most, all.filter(([a]) => mine.has(a)).reduce((s, [, , r]) => s + r, 0)); }, clock = setInterval(look, 150);
const began = Date.now(), calls = await decide(hermes({ url: back, door: `http://127.0.0.1:${port}`, model: MODEL, homes: '/nowhere', seconds: 40 }), facts, possible(now), now, 60, 'MarbLe1111111111111111111111111111111111111'); clearInterval(clock);
ok('the real Hermes decides through its door', calls[0]?.tool === 'update' && calls[0].text === text, JSON.stringify(calls) + (calls.length ? '' : said.slice(-500))); ok('it took', Date.now() - began < 40_000, `${((Date.now() - began) / 1000).toFixed(1)} s`);
ok('the model got our key, Hermes never had it', seen.length && seen.every(s => s.key === `Bearer ${KEY}`) && !said.includes(KEY)); ok('and only questions came through', seen.every(s => s.path === '/v1/chat/completions'), `${seen.length}, the longest ${Math.max(...seen.map(s => s.size))} letters, streamed: ${seen[0]?.stream}`);
ok('memory', most > 0, `the door ${Math.round(idle / 1024)} MB, door and one thought at most ${Math.round(most / 1024)} MB`);
p.kill('SIGKILL'); await way.stop(); model.closeAllConnections(); model.close(); console.log('bad:', bad); process.exit(bad ? 1 : 0);
