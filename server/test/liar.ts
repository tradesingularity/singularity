// Something that stands in front of an address and can go down, or change what it says.
import { createServer } from 'node:http';

export type Change = (method: string, params: any[], result: any) => any; // eslint-disable-line
export async function liar(to: string) {
  const me = { url: '', down: false, change: null as Change | null, stop: () => { server.closeAllConnections(); server.close(); } };
  const server = createServer(async (q, r) => {
    if (me.down) return void r.destroy(); let body = ''; for await (const x of q) body += x;
    try {
      const a = await fetch(to + (q.url === '/' ? '' : q.url), { method: q.method, ...(q.method === 'POST' && { body, headers: { 'content-type': 'application/json' } }) }), text = await a.text(); let out = text;
      if (me.change && q.method === 'POST') { const asked = JSON.parse(body), said = JSON.parse(text); if (!Array.isArray(asked) && said.result !== undefined) { const result = me.change(asked.method, asked.params, said.result); if (result !== undefined) out = JSON.stringify({ ...said, result }); } }
      r.writeHead(a.status, { 'content-type': 'application/json' }); r.end(out);
    } catch { r.destroy(); }
  });
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done)); me.url = `http://127.0.0.1:${(server.address() as { port: number }).port}`; return me;
}
