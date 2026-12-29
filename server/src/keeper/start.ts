import { createServer } from 'node:http';
import { Connection, PublicKey } from '@solana/web3.js';
import { SINGULARITY_WALLET } from '../chain/config.ts';
import { MINUTES, POINTS } from '../chain/rules.ts';
import { Keeper } from './keeper.ts';
import type { Mind } from './mind.ts';
import type { Sealer } from './sealer.ts';

export type KeeperSettings = { /** two Solana connections. For real money of two different companies */ rpc: string; rpc2: string; /** the market server, and its address for the public */ market: string; pages?: string; /** shows the market server that it is us */ front?: string; port: number; host?: string; sealer: Sealer; mind: Mind; patience?: number; /** how many AIs may think at the same time */ atOnce?: number; /** ms between two looks at the market */ pause?: number; /** only on a private copy, where time can jump */ leap?: boolean; /** only tells addresses, for tests */ idle?: boolean };

/** What the proof page says. Honest first: everything that people could still change is in the first list. */
function proof(sealer: Sealer) {
  const phala = sealer.sealed === 'phala', usd = (n: number) => `$${n.toLocaleString('en-US')}`;
  return {
    // both lists carry on their headline on the proof page: "What humans can still do" and "What no human can do any more"
    canChange: [
      ...(phala ? ['The owner of the app on Phala can allow new code, for as long as it has an owner. Ending that takes two things in one step: no more upgrades, and no owner', 'Intel and Phala make the chip and the program around it. You trust that they work']
        : [`Whoever runs this computer can read the keys. This is practice with fake money, and they come from ${sealer.note}, not from a sealed chip`]),
      'The one who launched it can sell their coins. That ends their share of the fees',
      'They can also hold coins in a second wallet. Our code only sees the one that launched it',
      'We can switch the program off. Then nobody decides, and the fees wait in the pool',
      'We choose the two services through which it reads Solana. When they disagree, it does nothing. If both tell the same lie, it is fooled',
      'We can take this website offline. While it is, no time counts as silence',
      'Whoever runs the AI model can influence what it writes and picks, but only from its fixed list',
      'The founder keeps running $SNGL itself. It is never taken over',
    ],
    cannotChange: [
      'Get the key of the coin back',
      'Undo the takeover. It is written on Solana once',
      `Move the point of a takeover after the launch. It stands in the coin itself: at the launch, at ${usd(POINTS.early)} or at ${usd(POINTS.graduation)}, as an average over ${MINUTES} minutes`,
      'Change how the fees are split. It is a fixed table in the code',
      'Make more of a coin, or take the money out of the pool it trades in',
      `Send its money to anybody. It can only go to the wallet that launched the coin, to Singularity (${SINGULARITY_WALLET.toBase58()}), into its next coin and into network fees`,
      'Change what it said. Every line in its log is signed by its own wallet',
    ],
  };
}

/** The keeper with its small door. It gives away public addresses, the proof and who was seen when. It takes no orders from anybody. */
export async function startKeeper(s: KeeperSettings) {
  const keeper = new Keeper({ a: new Connection(s.rpc, 'confirmed'), b: new Connection(s.rpc2, 'confirmed'), market: s.market, pages: s.pages ?? s.market, front: s.front, sealer: s.sealer, mind: s.mind, patience: s.patience, atOnce: s.atOnce, leap: s.leap }), self = (await s.sealer.key('singularity/keeper')).publicKey; let asked = 0; const clock = setInterval(() => { asked = 0; }, 60_000);
  const seal = { sealed: s.sealer.sealed, code: s.sealer.code, model: s.mind.model, address: self.toBase58(), quote: await s.sealer.quote(self.toBytes()).catch(() => null), ...proof(s.sealer) };
  const server = createServer(async (req, res) => {
    const say = (v: unknown, status = 200) => { res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }); res.end(JSON.stringify(v)); }, [what, mint = ''] = (req.url ?? '').split('?')[0].split('/').filter(Boolean);
    if (req.method !== 'GET' || asked++ > 3000) return say({ error: 'Not now.' }, req.method === 'GET' ? 429 : 405);
    if (what === 'seal') return say(seal); if (what === 'watch') return say(keeper.watching()); if (what === 'health') return say({ ok: true, coins: keeper.known.size });
    if (what === 'address') { try { return say({ address: await keeper.address(new PublicKey(mint).toBase58()) }); } catch { return say({ error: 'That is not the address of a coin.' }, 400); } }
    if (what === 'take') { const no = await keeper.take(mint).catch(() => null); return no ? say(no) : say({ error: 'No answer.' }, 503); }
    say({ error: 'There is nothing here.' }, 404);
  });
  await new Promise<void>((done, fail) => { server.once('error', fail); server.listen(s.port, s.host ?? '127.0.0.1', done); }); const running = s.idle ? null : keeper.run(s.pause ?? 10_000);
  return { keeper, url: `http://127.0.0.1:${s.port}`, stop: async () => { clearInterval(clock); keeper.stop(); server.closeAllConnections(); server.close(); await running; } };
}
