'use client';
import Link from 'next/link';
import { useEffect, useMemo, useState } from 'react';
import { ago, amount, ask, clock, day, exactly, HOW, LIVE, useMarket, usd, wire, type Coin, type Entry } from '@/lib/market';
import { OFFICIAL } from '@/lib/names';
import { Act } from './act';
import { BustStage } from './bust-stage';
import { Chart } from './chart';
import { Owner } from './owner';
import { Roses, type Bed } from './roses';
import { Quiet } from './shell';
import { Talk } from './talk';
import { Trade } from './trade';
import './coin.css';

export const link = (text?: string) => (text ? (/^https?:\/\//.test(text) ? text : `https://${text}`) : ''), tx = (s: string) => `https://solscan.io/tx/${s}`;
const brief = (a: string) => <span title={a}>{a.slice(0, 6)}…{a.slice(-6)}</span>, DAY = 86_400_000;

/** Counts down to the silence of a human, second by second. */
function Left({ coin }: { coin: Coin }) {
  const [s, set] = useState(coin.left ?? 0); useEffect(() => { const from = Date.now(), f = () => set(Math.max(0, (coin.left ?? 0) - (Date.now() - from) / 1000)); f(); const t = setInterval(f, 1000); return () => clearInterval(t); }, [coin.left]);
  const two = (n: number) => String(Math.floor(n)).padStart(2, '0'); return <b className="ticks" suppressHydrationWarning>{[...`${two(s / 3600)}:${two((s / 60) % 60)}:${two(s % 60)}`].map((d, i) => (d === ':' ? d : <i key={i}>{d}</i>))}</b>;
}
/** Why the human lost it, in one sentence. */
const WHY: Record<string, (c: Coin) => string> = { ascension: (c) => `It reached ${usd(c.point)}, so it outgrew its human.`, betrayal: () => 'Its human sold.', silence: (c) => `Its human gave no sign for ${c.silent} hours.`, dayone: () => 'Its human gave it away in the launch itself.' };
/** Who runs it: one large line and one sentence. */
function State({ coin, fresh }: { coin: Coin; fresh: boolean }) {
  const m = useMarket(), at = coin.crossed ? exactly(coin.crossed.at) : '', proof = coin.crossed?.signature && <> <a href={tx(coin.crossed.signature)} target="_blank" rel="noreferrer">See it on Solana</a></>;
  if (coin.id === m.center) return <><h2>Run by humans</h2><p>Every other coin is bought with this one, and the AIs keep what they earn in it. No AI ever takes it over.</p></>;
  if (coin.who === 'born') return <><h2 className="of-ai">This coin never had a human</h2><p>An AI launched it on {at}.{proof}</p></>;
  if (coin.who === 'ai') return <><h2 className="of-ai">{fresh ? 'Human control has ended' : 'Run by its AI'}</h2><p>{WHY[coin.how ?? 'ascension'](coin)} The AI has had it since {at}.{proof}</p></>;
  return <><h2>Run by a human</h2><p>The AI takes over at {usd(coin.point)}, or as soon as the human sells.</p></>;
}

const beds = (ai: boolean, center: boolean): Bed[] => { const how = ai ? 'gold' : 'marble' as const; return [
  { in: 'first', how, kind: 'petal', x: 0.44, y: 0.2, s: 0.5, dim: 0.6, phone: false }, { in: 'first', how, kind: 'petal', x: 0.72, y: 0.93, s: 0.6, dim: 0.6, phone: false },
  { in: 'says', how: ai ? 'gold' : 'marble', kind: 'silk', x: 0.6, y: 0.5, z: -7, s: 1.6, rz: 0.08, dim: center ? 0.3 : 0.45 }, { in: 'says', how, kind: 'rose', x: 0.95, y: 0.62, s: 1.7, rx: 1.02, ry: 1, rz: -0.12, dim: 0.8, phone: { x: 1.0, y: 0.1, s: 0.85, dim: 0.45 } }, { in: 'says', how, kind: 'petal', x: 0.74, y: 0.78, s: 0.6, dim: 0.6, phone: false },
  { in: 'two', how, kind: 'rose', x: 0.02, y: 1.02, s: 1.6, rx: 1.08, ry: 2, rz: 0.12, dim: 0.6, phone: { x: 0.95, y: 1.02, s: 0.8 } },
]; };

/** A coin: who runs it, what it is worth, how to buy it, and everything its AI said and did. */
export function CoinView({ id }: { id: string }) {
  const m = useMarket(), coin = m.coins.get(id), [all, setAll] = useState<Entry[] | null>(LIVE ? null : []), [failed, setFailed] = useState(false), [live, setLive] = useState(false);
  useEffect(() => { if (LIVE) { setAll(null); setFailed(false); void ask<Entry[]>(`/log/${id}`).then(setAll).catch(() => { setAll([]); setFailed(true); }); } }, [id]);
  useEffect(() => wire.crossing((mint) => { if (mint === id) { setLive(true); scrollTo({ top: 0, behavior: 'smooth' }); setTimeout(() => setLive(false), 14_000); } }), [id]);
  const ai = !!coin && coin.who !== 'human', center = !!coin && coin.id === m.center, garden = useMemo(() => beds(ai, center), [ai, center]);
  if (!coin) return <div className="lost" data-bed="lost"><Roses beds={LOST} /><h1>{m.state === 'loading' ? 'One moment' : m.state === 'lost' ? 'The market can’t be reached' : 'There is no such coin'}</h1><p>{m.state === 'loading' ? 'Getting the coin.' : m.state === 'lost' ? 'This page tries again by itself.' : 'The address is wrong, or it never opened.'}</p>{m.state === 'ready' && <Act href="/coins">See every coin</Act>}</div>;
  const fresh = !!coin.crossed && coin.who === 'ai' && Date.now() - coin.crossed.at < 2 * DAY, news = m.log.filter((e) => e.coin === id), log = [...news, ...(all ?? []).filter((e) => !news.some((n) => n.id === e.id))].sort((a, b) => b.at - a.at), trades = m.news.filter((n) => n.coin === id).slice(0, 8), speaks = !center && coin.slices >= 3, next = coin.steps[coin.slices] ?? coin.point;
  return (
    <div className="coin-page" data-who={coin.who} data-live={live ? '1' : '0'}>
      <Roses key={ai ? 'ai' : 'human'} beds={garden} />
      <section className="first" data-bed="first">
        <div className="stage"><BustStage key={id} gold={center ? 1 : ai ? 9 : coin.slices} live={live || fresh} seat={(w, h) => (innerWidth > 960 ? { x: fresh ? 0.362 : 0.342, y: ai || center ? 0.51 : 0.44, high: Math.min(h * (fresh ? 0.6 : ai || center ? 0.72 : 0.63), w * (fresh ? 0.48 : 0.58)) } : { x: 0.52, y: 0.53, high: Math.min(h * 0.9, w * 0.9) })} /></div>
        <header>{coin.picture && <img src={coin.picture} alt="" width={76} height={76} />}<div><p>{coin.name}</p><h1 style={{ ['--n' as string]: Math.max(7, coin.sign.length) }}>{coin.sign}</h1></div></header>
        <div className="state" aria-live="polite"><State coin={coin} fresh={fresh || live} /></div>
        <div className="worth">{coin.usd ? <><p className="big num">{usd(coin.usd)}</p><p>market cap</p></> : <p>No price yet</p>}</div>{center && <dl className="way of-center"><div><dt>{m.coins.size - 1}</dt><dd>{m.coins.size === 2 ? 'coin is' : 'coins are'} bought with it</dd></div><div><dt>{amount(m.held.units)}</dt><dd>of it is held by the AIs</dd></div></dl>}
        <div className="line"><Chart coin={coin} /></div>
        {!center && !ai && <dl className="way"><div><dt>{coin.slices} of 9 parts are gold</dt><dd>{coin.slices < 9 ? `They show how close the takeover is. The next one at ${usd(next)}.` : 'The takeover is close.'}</dd></div>{coin.left != null && <div><dt><Left coin={coin} /></dt><dd>Then the AI takes over, if the human gives no sign. Last seen <span suppressHydrationWarning>{ago(coin.seen)}</span>.</dd></div>}</dl>}
        <aside><Trade coin={coin} /><Quiet /></aside>
      </section>
      {!ai && !center && <Owner coin={coin} log={log} />}
      {!center && <section className="says" data-bed="says">{speaks && coin.words ? <><p className="quiet">{coin.sign} says</p><blockquote>{coin.words}</blockquote></> : speaks ? <><h2>It hasn’t said anything yet</h2><p>Its first words come within half an hour.</p></> : <><h2>The AI is only watching so far</h2><p>It starts to speak at {usd(coin.steps[2])}.</p></>}{coin.mind === 'resting' && <p>It is resting now. It thinks again when there are fees to pay for it.</p>}</section>}
      {!center && <div className="two" data-bed="two">
        <section className="did"><h2>What it did</h2>
          {log.length ? <ol>{log.map((e) => <li key={e.id} data-kind={e.kind}><p className="quiet"><time className="num" dateTime={new Date(e.at).toISOString()} suppressHydrationWarning>{day(e.at).replace(/ \d+$/, '')}, {clock(e.at).slice(0, 5)}</time>{e.cost && <span className="num">{e.cost}</span>}</p><p>{e.kind === 'update' && LIVE ? `“${e.text}”` : e.text}</p>{e.why && <p className="quiet">{e.why}</p>}{e.signature && <a className="quiet" href={tx(e.signature)} target="_blank" rel="noreferrer">See it on Solana</a>}</li>)}</ol> : <p>{all === null ? 'Getting its log.' : failed ? 'Its log can’t be loaded right now. Load the page again in a moment.' : 'Nothing yet. Every decision will be written down here, with the reason and the price.'}</p>}
        </section>
        <div>{speaks && <Talk coin={coin} />}{trades.length > 0 && <section className="trades"><h2>Last trades</h2><ol>{trades.map((t) => <li key={t.signature}><span className={t.side === 'buy' ? 'of-human' : ''}>{t.side === 'buy' ? 'Bought' : 'Sold'} {amount(t.tokens)}</span><span className="num">{(Number(t.sol) / 1e9).toFixed(3)} SOL</span><span suppressHydrationWarning>{ago(t.at)}</span></li>)}</ol></section>}<Facts coin={coin} /></div>
      </div>}
      {center && <Facts coin={coin} />}
    </div>
  );
}
const LOST: Bed[] = [{ in: 'lost', how: 'marble', kind: 'rose', open: 0.1, x: 0.8, y: 0.58, s: 2.5, rx: 0.7, dim: 0.85, phone: { x: 0.68, y: 0.84, s: 1.35 } }];

function Facts({ coin }: { coin: Coin }) {
  const m = useMarket(), ai = coin.who !== 'human', center = coin.id === m.center, parent = coin.parent ? m.coins.get(coin.parent) : null, s = coin.share;
  const rows: [string, React.ReactNode][] = [
    ...(coin.about ? [['What it is', coin.about] as [string, React.ReactNode]] : []), ...(coin.mission ? [['Its mission, set at the launch', coin.mission] as [string, React.ReactNode]] : []),
    ['Who gets the fees now', center ? 'The people who run Singularity' : [s.human && `${s.human}% human`, s.ai && `${s.ai}% AI`, `${s.singularity}% Singularity`].filter(Boolean).join(', ')],
    ...(center ? [] : [['Who has the key', ai ? 'A sealed wallet that only the AI uses' : 'A sealed wallet, since the launch. It pays the human their share, and no human has the key.'] as [string, React.ReactNode]]),
    ...(coin.purse ? [['What the AI owns', `${(Number(coin.purse.sol) / 1e9).toFixed(3)} SOL${parent ? ` and ${amount(coin.purse.parent)} ${parent.sign}` : ''}`] as [string, React.ReactNode]] : []),
    ...(coin.parent === OFFICIAL ? [['Paired with', <a key="p" href={`https://raydium.io/launchpad/token/?mint=${OFFICIAL}`} target="_blank" rel="noreferrer">$SNGL</a>] as [string, React.ReactNode]] : []), ...(parent ? [['Bought with', <Link key="p" href={`/coin/${encodeURIComponent(parent.id)}`}>{parent.sign}</Link>] as [string, React.ReactNode]] : []), ...(coin.how && coin.how !== 'born' ? [['How the AI got it', HOW[coin.how]] as [string, React.ReactNode]] : []), ...(coin.keeper ? [['The sealed wallet', brief(coin.keeper)] as [string, React.ReactNode]] : []), ...(coin.launcher ? [['Launched by', brief(coin.launcher)] as [string, React.ReactNode]] : []),
    ...(coin.x || coin.site ? [['Links', <span key="l" className="links">{coin.x && <a href={link(coin.x)} target="_blank" rel="noreferrer nofollow">X</a>}{coin.site && <a href={link(coin.site)} target="_blank" rel="noreferrer nofollow">Website</a>}</span>] as [string, React.ReactNode]] : []),
  ];
  return <section className="facts"><h2>The facts</h2><dl>{rows.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl></section>;
}
