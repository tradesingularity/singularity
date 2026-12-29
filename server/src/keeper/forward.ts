import { createServer } from 'node:http';

/** `url` of the real model, up to /v1. `most`: questions a minute, so a mistake can't run up a bill. */
export type Forward = { url: string; model: string; key?: string; port: number; host?: string; seconds?: number; most?: number };

export const MOST_QUESTION = 400_000, MOST_REPLY = 2_000_000, MOST_WORDS = 2000;
/** Everything a question to the model may have. What is not in this list is left out, for example how many answers it wants. */
const FIELDS = ['messages', 'tools', 'tool_choice', 'parallel_tool_calls', 'temperature', 'top_p', 'max_tokens', 'max_completion_tokens', 'stream', 'stream_options', 'reasoning_effort', 'stop', 'seed'];

/**
 * The only way out of the container of Hermes. It lets one kind of question through, to one model, and adds the key on the way.
 * So the container of Hermes has no key and no internet. The key is never in an answer, also not when the model's company repeats it in an error.
 */
export async function startForward(o: Forward) {
  let asked = 0; const clock = setInterval(() => { asked = 0; }, 60_000), hide = (t: string) => (o.key ? t.replaceAll(o.key, '(key)') : t);
  const server = createServer(async (req, res) => {
    const no = (status: number, message: string) => { if (res.headersSent) return res.destroy(); res.writeHead(status, { 'content-type': 'application/json', connection: 'close' }); res.end(JSON.stringify({ error: { message } })); };
    try {
      if (req.method !== 'POST' || req.url !== '/v1/chat/completions') return no(404, 'Only questions to the model go through here.');
      if (++asked > (o.most ?? 40)) return no(429, 'Too many questions in one minute.');
      const parts: Buffer[] = []; let size = 0; for await (const part of req) { size += (part as Buffer).length; if (size > MOST_QUESTION) return no(413, 'That question is too long.'); parts.push(part as Buffer); }
      let q: Record<string, unknown>; try { q = JSON.parse(Buffer.concat(parts).toString('utf8')); } catch { return no(400, 'That is not a question.'); }
      if (!q || typeof q !== 'object' || !Array.isArray(q.messages)) return no(400, 'That is not a question.');
      if (q.model !== o.model) return no(403, 'Only one model is allowed here.');
      const ask: Record<string, unknown> = { model: o.model }; for (const f of FIELDS) if (q[f] !== undefined) ask[f] = q[f];
      const words = Number(ask.max_completion_tokens ?? ask.max_tokens ?? MOST_WORDS); delete ask.max_completion_tokens; ask.max_tokens = words > 0 && words < MOST_WORDS ? Math.floor(words) : MOST_WORDS;
      const stop = new AbortController(), bell = setTimeout(() => stop.abort(), (o.seconds ?? 100) * 1000); res.on('close', () => { clearTimeout(bell); stop.abort(); });
      const r = await fetch(`${o.url.replace(/\/$/, '')}/chat/completions`, { method: 'POST', redirect: 'error', signal: stop.signal, headers: { 'content-type': 'application/json', ...(o.key && { authorization: `Bearer ${o.key}` }) }, body: JSON.stringify(ask) });
      // the words of an error stay here: they can hold the key, or a part of it
      if (!r.ok || !r.body) { console.error(`model: ${r.status}`, hide((await r.text().catch(() => '')).slice(0, 300)).replace(/\s+/g, ' ')); return no(r.status === 429 ? 429 : r.status >= 500 ? 502 : 400, `The model answered with ${r.status}.`); }
      res.writeHead(200, { 'content-type': /event-stream/.test(r.headers.get('content-type') ?? '') ? 'text/event-stream' : 'application/json', 'cache-control': 'no-store' });
      let got = 0; for await (const part of r.body) { got += part.length; if (got > MOST_REPLY) { stop.abort(); return res.destroy(); } if (!res.write(part)) await new Promise<void>(go => { const on = () => { res.off('drain', on); res.off('close', on); go(); }; res.on('drain', on); res.on('close', on); }); } res.end();
    } catch (x) { console.error('model:', hide(String((x as Error).message))); no(502, 'The model does not answer.'); }
  });
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(o.port, o.host ?? '127.0.0.1', done); }); const at = server.address() as { port: number };
  return { port: at.port, stop: async () => { clearInterval(clock); server.closeAllConnections(); await new Promise(done => server.close(done)); } };
}
