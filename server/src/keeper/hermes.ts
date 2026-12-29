import { spawn } from 'node:child_process';
import { mkdirSync, realpathSync } from 'node:fs';
import path from 'node:path';
import { MOST_ANSWER } from './mind.ts';
import type { Mind } from './mind.ts';
import { asSchema } from './tools.ts';
import { GETS, GOAL, OVER, SHARE, SPELLED, UNDER, UNLESS, WORTH, truth } from './truth.ts';
import type { RawCall } from './tools.ts';

export const HERE = path.resolve(import.meta.dirname, '../../../mind'), PYTHON = path.join(HERE, 'run/venv/bin/python');
/** What the operating system lets a thought do on a Mac: read Hermes and its own memory, write its own memory, talk to the model. Not the project, not the keys, not the internet. */
export const fence = (home: string, port: number) => `(version 1)(allow default)
(deny network*)(allow network-outbound (remote ip "localhost:${port}"))
(deny file-write*)(allow file-write* (subpath "${home}") (literal "/dev/null") (literal "/dev/tty"))
(deny file-read-data (subpath "/Users") (subpath "/Volumes") (subpath "/private/tmp") (subpath "/private/var/folders"))(allow file-read-data (subpath "${home}") (subpath "${HERE}/hermes") (subpath "${HERE}/run/venv") (subpath "${HERE}/run/python") (literal "${HERE}/worker.py") (literal "${HERE}"))
(deny process-exec*)(allow process-exec (subpath "${HERE}/run/python") (subpath "${HERE}/run/venv"))`;

export type Hermes = { /** a server that speaks the usual chat-completions format, up to /v1 */ url: string; model: string; key?: string; /** a folder with one folder for each coin inside: its memory */ homes: string; /** seconds for one thought */ seconds?: number; /** let the model think in words first: slower, for larger models */ think?: boolean; /** this whole program already runs in a container that can reach nothing but the model. Without that it only runs on a Mac, behind the fence below */ fenced?: boolean; /** how many thoughts at the same time, each of another coin. One when the model runs on this computer */ atOnce?: number; /** the door of a container of its own, where Hermes runs without a key and without internet (mind/door.py). `url` is then our forwarder, as that container sees it (forward.ts) */ door?: string; /** for tests: what Hermes says besides its answer */ heard?: (text: string) => void };
/** Hermes Agent as the mind: one process for one thought, without a key, inside a fence. */
export function hermes(o: Hermes): Mind {
  if (o.door && o.key) throw new Error('The key of the model never goes to the container of Hermes. It belongs into the forwarder.');
  if (!o.door && process.platform !== 'darwin' && !o.fenced) throw new Error('Hermes only runs behind a fence: on a Mac, or in a container of its own (MIND_FENCED=yes).');
  const port = Number(new URL(o.url).port || 443); const lanes = Array.from({ length: Math.max(1, o.atOnce ?? 1) }, () => ({ waiting: 0, last: Promise.resolve() as Promise<unknown> }));
  /** the same thought, but in the container next door. The answer is only what Hermes wants, the keeper checks it like any other */
  const far = async (coin: string, job: object, stop: AbortSignal): Promise<RawCall[]> => {
    const r = await fetch(`${o.door}/think`, { method: 'POST', signal: stop, redirect: 'error', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ coin, job }) }); let text = ''; const d = new TextDecoder(); for await (const part of r.body ?? []) { text += d.decode(part, { stream: true }); if (text.length > MOST_ANSWER * 4) throw new Error('The answer of Hermes is too long.'); }
    const v = JSON.parse(text) as { calls?: unknown; error?: unknown }; if (!r.ok || !Array.isArray(v.calls)) throw new Error(String(v.error ?? `The door of Hermes answered ${r.status}.`).slice(0, 200)); return v.calls as RawCall[];
  };
  const near = (coin: string, job: object, stop: AbortSignal) => new Promise<RawCall[]>((done, fail) => {
    if (stop.aborted) return fail(new Error('Too late.')); if (!/^[1-9A-HJ-NP-Za-km-z]{20,60}$/.test(coin)) return fail(new Error('That is not a coin.')); const made = path.join(o.homes, coin); mkdirSync(made, { recursive: true, mode: 0o700 }); const home = realpathSync(made);
    const run = [PYTHON, path.join(HERE, 'worker.py')], mac = process.platform === 'darwin', [file, ...args] = mac ? ['/usr/bin/sandbox-exec', '-p', fence(home, port), ...run] : run;
    // nothing of the keeper's own surroundings goes along
    const p = spawn(file, args, { cwd: home, detached: true, stdio: ['pipe', 'pipe', 'pipe'], env: { PATH: '/usr/bin:/bin', HOME: home, HERMES_HOME: home, TMPDIR: home, LANG: 'en_US.UTF-8', OTEL_SDK_DISABLED: 'true', PYTHONDONTWRITEBYTECODE: '1', PYTHONSAFEPATH: '1' } });
    let out = '', said = '', ended = false; const end = () => { if (ended) return; ended = true; stop.removeEventListener('abort', kill); }, kill = () => { try { process.kill(-p.pid!, 'SIGKILL'); } catch { /* already gone */ } end(); fail(new Error('The thought took too long.')); };
    stop.addEventListener('abort', kill); p.stderr.on('data', d => { said = (said + d).slice(-600); o.heard?.(String(d)); }); p.stdout.on('data', d => { out += d; o.heard?.(String(d)); if (out.length > MOST_ANSWER * 4) kill(); }); p.stdin.on('error', () => {}); p.on('error', x => { end(); fail(x); });
    p.on('close', code => { if (ended) return; end(); const last = out.split('\n').findLast(l => l.startsWith('@@')); if (code !== 0 || !last) return fail(new Error(`Hermes stopped without an answer (${code}).`)); try { const calls = JSON.parse(last.slice(2)) as RawCall[]; if (!calls.length) console.error(`mind: ${coin}: nothing to use:`, said.replace(/\s+/g, ' ')); done(calls); } catch (x) { fail(x); } });
    p.stdin.end(`${JSON.stringify(job)}\n`);
  });
  return { model: `Hermes Agent 1.1.1 with ${o.model}`, ask(facts, tools, stop, coin) { const lane = lanes.reduce((a, b) => (b.waiting < a.waiting ? b : a)), mine = lane.last.then(() => (o.door ? far : near)(coin, { facts, tools: asSchema(tools), url: o.url, model: o.model, key: o.key, truth: { ...truth(facts), over: OVER, under: UNDER, unless: UNLESS, share: SHARE, gets: GETS, worth: WORTH, goal: GOAL, spelled: SPELLED }, seconds: o.seconds ?? 60, think: o.think }, stop)); lane.waiting++; lane.last = mine.catch((x: Error) => console.error(`mind: ${coin}:`, x.message)).finally(() => { lane.waiting--; }); return mine; } };
}
