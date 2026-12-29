// Copies what is public about every coin to this computer: names, texts, pictures.  node deploy/phala/backup.mjs [address] [folder]
// Only new pictures are fetched, and nothing is ever deleted here.
import { existsSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
const [, , api = 'https://tradesingularity.com/api', to = join(import.meta.dirname, 'out/backup')] = process.argv, get = async (path) => { const r = await fetch(api + path, { signal: AbortSignal.timeout(20_000), redirect: 'error' }); if (!r.ok) throw new Error(`${path}: ${r.status}`); return Buffer.from(await r.arrayBuffer()); };
mkdirSync(join(to, 'i'), { recursive: true }); const text = await get('/state'), { coins } = JSON.parse(text.toString()); let fresh = 0; const failed = [];
for (const c of coins) {
  const name = c.picture && basename(new URL(c.picture, api).pathname); if (!name || !/^[\w.-]+$/.test(name) || existsSync(join(to, 'i', name))) continue;
  try { writeFileSync(join(to, 'i', `${name}.part`), await get(`/i/${name}`)); renameSync(join(to, 'i', `${name}.part`), join(to, 'i', name)); fresh++; } catch (x) { failed.push(x.message); }
}
writeFileSync(join(to, `state-${new Date().toISOString().slice(0, 10)}.json`), text); console.log(`${coins.length} coins, ${fresh} new pictures${failed.length ? `, NOT copied: ${failed.join(', ')}` : ''}`); if (failed.length) process.exit(1);
