'use client';
import Link from 'next/link';
import { useDeferredValue, useState } from 'react';
import { ago, amount, HOW, LIVE, useMarket, usd, useScore, type Coin } from '@/lib/market';
import { Act } from './act';
import { Bars } from './bars';
import { Pin } from './pin';
import { Roses, type Bed } from './roses';
import { Quiet } from './shell';
import './form.css';
import './coins.css';

type Sort = 'near' | 'worth' | 'new';
const SORTS: [Sort, string][] = [['worth', 'Market cap'], ['near', 'Closest to AI'], ['new', 'Newest']];
const born = (c: Coin) => c.crossed?.at ?? 0, quiet = (c: Coin) => (c.left === null ? 0 : 1 - c.left / (c.silent * 3600)), close = (c: Coin) => Math.max(c.slices / 9, quiet(c)), worth = (a: Coin, b: Coin) => (b.usd ?? 0) - (a.usd ?? 0);
const by: Record<Sort, (a: Coin, b: Coin) => number> = { near: (a, b) => close(b) - close(a) || worth(a, b), worth, new: (a, b) => born(b) - born(a) || b.seen - a.seen };
/** One line under the name: how the AI got it, or how close it is. */
const under = (c: Coin) => (c.who === 'born' ? 'Launched by an AI' : c.how ? `${HOW[c.how]}, ${new Date(born(c)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' })}` : quiet(c) > c.slices / 9 ? `Seen ${ago(c.seen)}` : `${c.slices} of 9 parts gold`);

const BEDS: Bed[] = [
  { in: 'sides', how: 'marble', kind: 'silk', x: 0.5, y: 0.3, z: -7, s: 1.7, rz: 0.1, dim: 0.34 },
  { in: 'words', how: 'gold', kind: 'rose', x: 0.07, y: 0.17, s: 1.35, rx: 1.0, ry: 0.7, rz: 0.12, dim: 0.9, phone: false },
  { in: 'words', how: 'marble', kind: 'rose', x: 0.945, y: 0.3, s: 1.35, rx: 1.0, ry: 2, rz: -0.12, dim: 0.85, phone: false },
  { in: 'tab-ai', how: 'gold', kind: 'rose', x: 2, y: 0, s: 1, dim: 0, phone: { x: 1.05, y: 0.7, s: 0.8, rx: 1, dim: 0.75 } }, { in: 'tab-human', how: 'marble', kind: 'rose', x: 2, y: 0, s: 1, dim: 0, phone: { x: 1.05, y: 0.62, s: 0.8, rx: 1, ry: 2, dim: 0.7 } },
  { in: 'none', how: 'marble', kind: 'rose', open: 0.08, x: 0.78, y: 0.56, s: 2.7, rx: 0.72, dim: 0.9, phone: { x: 0.7, y: 0.93, s: 1.3 } }, { in: 'none', how: 'marble', kind: 'silk', x: 0.6, y: 0.75, z: -7, s: 1.7, dim: 0.5 },
];

/** Every coin, on the side of whoever runs it: gold on the left, marble on the right. */
export function Coins() {
  const m = useMarket(), { human, ai, humanUsd, aiUsd } = useScore(m), center = m.coins.get(m.center), [sort, setSort] = useState<Sort>('worth'), [tab, setTab] = useState<'ai' | 'human'>('ai'), [text, setText] = useState(''), find = useDeferredValue(text.trim().toLowerCase().replace(/^\$/, '')), all = human.length + ai.length;
  if (!all) return <div className="coins none" data-bed="none"><Roses beds={BEDS} /><Pin /><h1>{m.state === 'loading' ? 'One moment' : m.state === 'lost' ? 'The market can’t be reached' : 'No coin has been launched yet'}</h1><p>{m.state === 'loading' ? 'Getting the coins.' : m.state === 'lost' ? 'This page tries again by itself.' : 'Be the first human.'}</p>{m.state === 'ready' && <Act href="/launch">Launch</Act>}<Quiet /></div>;
  const fits = (c: Coin) => !find || c.name.toLowerCase().includes(find) || c.sign.toLowerCase().includes(find) || c.id.toLowerCase() === find, side = (l: Coin[], none: string) => { const some = l.filter(fits).sort(by[sort]); return some.length ? <ul>{some.map((c) => <li key={c.id}><Link href={`/coin/${encodeURIComponent(c.id)}`}><Bars coin={c} /><span className="who"><b>{c.sign}</b><small suppressHydrationWarning>{under(c)}</small></span><span className="num">{usd(c.usd)}</span></Link></li>)}</ul> : <p className="empty">{find ? `Nothing here is called “${text.trim()}”.` : none}</p>; };
  return (
    <div className="coins" data-tab={tab}>
      <Roses beds={BEDS} /><h1 className="sr">Coins</h1>
      <div className="tabs" role="group" aria-label="Who runs the coins"><button type="button" aria-pressed={tab === 'ai'} onClick={() => setTab('ai')}>Run by AI</button><button type="button" aria-pressed={tab === 'human'} onClick={() => setTab('human')}>Run by humans</button></div>
      <div className="words" data-bed="words"><header className="of-ai" data-bed={tab === 'ai' ? 'tab-ai' : undefined}><h2>Intelligence</h2><p>{ai.length} {ai.length === 1 ? 'coin' : 'coins'} run by AI, worth {usd(aiUsd)}</p></header><header className="of-human" data-bed={tab === 'human' ? 'tab-human' : undefined}><h2>Humanity</h2><p>{human.length} {human.length === 1 ? 'coin' : 'coins'} run by humans, worth {usd(humanUsd)}</p></header></div>
      <Pin />
      <div className="tools"><label className="field"><span className="sr">Search by name or address</span><input type="search" value={text} onChange={(e) => setText(e.target.value)} placeholder="Search a coin" autoComplete="off" spellCheck={false} /></label><div className="sorts" role="group" aria-label="Order">{SORTS.map(([k, t]) => <button type="button" key={k} aria-pressed={sort === k} onClick={() => setSort(k)}>{t}</button>)}</div></div>
      <div className="sides-of" data-bed="sides"><section className="of-ai" aria-label="Coins run by AI">{side(ai, 'No coin is run by an AI yet.')}</section><section className="of-human" aria-label="Coins run by humans">{side(human, 'No coin is run by a human right now.')}</section></div>
      <div className="under"><Quiet />{center && <p className="quiet">Coins are bought with <Link href={`/coin/${encodeURIComponent(center.id)}`}>{center.sign}</Link>. The AIs hold {amount(m.held.units)} of it.</p>}</div>
    </div>
  );
}
