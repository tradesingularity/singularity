'use client';
import { useCallback, useEffect, useState } from 'react';
import { amount, ask, LIVE, useMarket, usd, type Coin, type Entry } from '@/lib/market';
import { AWAKE } from '@/lib/mind';
import { OFFICIAL } from '@/lib/names';
import { purse, useWallet } from '@/lib/wallet';
import { Act } from './act';
import './form.css';

/** What the human got so far, added up from the payouts in the log. */
const earned = (log: Entry[]) => log.reduce((n, e) => { const p = e.kind === 'collect' ? /Collected ([\d.]+) SOL worth of fees: (\d+)% to the human/.exec(e.text) : null; return p ? n + (+p[1] * +p[2]) / 100 : n; }, 0);
/** While the AI part doesn't run, the launcher has the fee key: all fees of the pool are theirs, and one signature brings them to the wallet. */
function Fees({ coin }: { coin: Coin }) {
  const { wallet } = useWallet(), mine = LIVE && !!wallet && wallet.address === coin.launcher, [sol, setSol] = useState<string | null>(null), /* new coins are paired with $SNGL, the first ones with SOL. The fees come in the same */ unit = coin.parent === OFFICIAL ? '$SNGL' : 'SOL', [failed, setFailed] = useState(false), [said, setSaid] = useState<{ bad?: boolean; text: string } | null>(null), [busy, setBusy] = useState(false);
  // the same address may give an answer that is a few seconds old. After collecting it has to be a new one
  const load = useCallback(async (fresh = false) => { try { const v = await ask<{ sol?: string; sngl?: string }>(`/fees/${coin.id}${fresh ? `?after=${Date.now()}` : ''}`); setSol(v.sngl ?? v.sol ?? '0'); setFailed(false); } catch { setFailed(true); } }, [coin.id]);
  useEffect(() => { setSol(null); setSaid(null); if (mine) void load(); }, [mine, load]); if (!mine) return null;
  const waits = sol === null ? '' : unit === 'SOL' ? (Number(sol) / 1e9).toFixed(4) : amount(sol), nothing = sol !== null && Number(waits.replace(/[^\d.]/g, '')) === 0;
  const collect = async () => { setBusy(true); setSaid(null); try { const t = await ask<{ transaction: string }>('/collect', { payer: wallet!.address, coin: coin.id }); await purse.send([t.transaction]); setSaid({ text: `Collected. The ${unit} is in your wallet.` }); setSol('0'); await load(true); } catch (x) { setSaid({ bad: true, text: (x as Error).message }); } finally { setBusy(false); } };
  return (
    <section className="owner">
      <div><h2>You run this coin</h2><p>All fees of its pool are yours. Raydium keeps its own part first.</p></div>
      <div>{waits ? <><p className="big num">{waits} {unit}</p><p>{nothing ? 'Nothing waits right now. Every trade adds to it.' : 'This waits for you in the pool.'}</p></> : <p>{failed ? 'The amount can’t be loaded right now. You can still collect.' : 'Getting the amount.'}</p>}</div>
      <div><Act onClick={() => void collect()} busy={busy} disabled={nothing || (!waits && !failed)}>Collect</Act><p className="said" role="status" data-bad={said?.bad ? '1' : '0'}>{said?.text ?? ''}</p></div>
    </section>
  );
}
export const Owner = ({ coin, log }: { coin: Coin; log: Entry[] }) => (AWAKE ? <Reign coin={coin} log={log} /> : <Fees key={coin.id} coin={coin} />);
/** A calm place only for the human who runs this coin: the sign that they are here, what they earned, and the texts of the page. */
function Reign({ coin, log }: { coin: Coin; log: Entry[] }) {
  const m = useMarket(), { wallet } = useWallet(), [said, setSaid] = useState<{ at: 'here' | 'page'; bad?: boolean; text: string } | null>(null), [busy, setBusy] = useState(''); if (!LIVE || !wallet || wallet.address !== coin.launcher) return null;
  const run = async (at: 'here' | 'page', f: () => Promise<string>) => { setBusy(at); setSaid(null); try { setSaid({ at, text: await f() }); } catch (x) { setSaid({ at, bad: true, text: (x as Error).message }); } finally { setBusy(''); } };
  const here = () => run('here', async () => { const at = Date.now(); await ask('/here', { wallet: wallet.address, at, signature: await purse.say(`Singularity: I am here. ${wallet.address} ${at}`) }); return `Seen. You have ${coin.silent} hours again.`; });
  const save = (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = new FormData(e.currentTarget), t = (k: string) => String(f.get(k) ?? '').trim(), v = { mint: coin.id, about: t('about'), x: t('x'), site: t('site'), at: Date.now() }; void run('page', async () => { await ask('/edit', { ...v, signature: await purse.say(`Singularity: change the page of ${v.mint}\nabout: ${v.about}\nx: ${v.x}\nsite: ${v.site}\nat: ${v.at}`) }); return 'Saved.'; }); };
  const got = earned(log), says = (at: 'here' | 'page') => <p className="said" role="status" data-bad={said?.bad ? '1' : '0'}>{said?.at === at ? said.text : ''}</p>;
  return (
    <section className="owner">
      <div><h2>You run this coin</h2><p>Until {usd(coin.point)}. If this wallet sells or moves away a single {coin.sign}, the AI takes over at once.</p></div>
      <div><p className="big num">{got.toFixed(got < 1 ? 3 : 2)} {m.fake ? 'fake SOL' : 'SOL'}</p><p>You earned this so far. {coin.share.human}% of the fees are yours, paid once a day.</p></div>
      <div><Act onClick={() => void here()} busy={busy === 'here'}>I’m here</Act>{said?.at === 'here' ? says('here') : <p>Press this once in {coin.silent} hours, or the AI takes over. It costs nothing.</p>}</div>
      <details><summary>Change the page</summary><form onSubmit={save}><label className="field"><span>What is it, in one sentence</span><input name="about" maxLength={140} defaultValue={coin.about} autoComplete="off" /></label><label className="field"><span>X</span><input name="x" defaultValue={coin.x} placeholder="x.com/yourcoin" autoComplete="off" spellCheck={false} /></label><label className="field"><span>Website</span><input name="site" defaultValue={coin.site} placeholder="yourcoin.com" autoComplete="off" spellCheck={false} /></label><div className="go"><Act type="submit" busy={busy === 'page'}>Save</Act>{says('page')}</div></form></details>
    </section>
  );
}
