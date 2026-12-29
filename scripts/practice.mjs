// The practice market and the finished site together: npm run practice   (needs npm run build:live once)
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('..', import.meta.url)), kids = [spawn('node', ['practice.ts'], { cwd: `${root}/server`, stdio: 'inherit' }), spawn('node', ['node_modules/next/dist/bin/next', 'start', '-p', '4720'], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] })];
let over = false; const end = () => { if (over) return; over = true; for (const k of kids) k.kill('SIGTERM'); }; for (const k of kids) k.on('exit', end); for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, end); console.log('The site: http://localhost:4720');
