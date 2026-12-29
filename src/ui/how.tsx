'use client';
import { useEffect, useRef, useState } from 'react';
import { stepsTo, useMarket, usd } from '@/lib/market';
import { MIND } from '@/lib/mind';
import { Act } from './act';
import { BustStage } from './bust-stage';
import { Roses, type Bed } from './roses';
import './form.css';
import './how.css';

const OUT = 3600;
/** The 72 hours of a silent human, in a few seconds. */
function Clock() {
  const [s, set] = useState(72 * 3600); useEffect(() => { const from = performance.now(); let f = 0; const go = () => { const t = Math.min(1, (performance.now() - from) / OUT); set(72 * 3600 * (1 - t)); if (t < 1) f = requestAnimationFrame(go); }; if (matchMedia('(prefers-reduced-motion: reduce)').matches) set(0); else go(); return () => cancelAnimationFrame(f); }, []);
  const two = (x: number) => String(Math.floor(x)).padStart(2, '0'); return <p className="ticks" aria-hidden="true">{[...`${two(s / 3600)}:${two((s / 60) % 60)}:${two(s % 60)}`].map((d, i) => (d === ':' ? d : <i key={i}>{d}</i>))}</p>;
}
/** What the head shows in each moment: how many parts are gold at first, and when all of it turns. */
const ACTS = [{ from: 1 }, { from: 3 }, { from: 6 }, { from: 8, takes: 700 }, { from: 5, takes: 900 }, { from: 2, takes: OUT + 200 }];

/** The way of one coin, moment by moment, while the head turns to gold next to it. */
function Way() {
  const m = useMarket(), steps = stepsTo(m.points.graduation, m.startUsd), box = useRef<HTMLElement>(null), [now, setNow] = useState(0), [gold, setGold] = useState(1), goal = usd(m.points.graduation);
  useEffect(() => { const all = [...box.current!.querySelectorAll<HTMLElement>('.moment')], f = () => { const line = innerHeight * (innerWidth > 960 ? 0.6 : 0.88); setNow(Math.max(0, all.filter((e) => e.getBoundingClientRect().top + (innerWidth > 960 ? e.offsetHeight * 0.3 : 34) < line).length - 1)); }; f(); addEventListener('scroll', f, { passive: true }); addEventListener('resize', f); return () => { removeEventListener('scroll', f); removeEventListener('resize', f); }; }, []);
  useEffect(() => { const a = ACTS[now]; setGold(a.from); if (!a.takes) return; const t = setTimeout(() => setGold(9), a.takes); return () => clearTimeout(t); }, [now]);
  const small: [string, string][] = [['You launch a coin and run it', '80% of the fee on every trade is yours. The AI has one of nine parts and only watches.'], [`Around ${usd(steps[2])} the AI starts to speak`, 'It writes updates and answers the people who hold the coin.'], [`Around ${usd(steps[5])} it starts to earn`, '10% of the fees go to its own wallet, and it pays for its own thinking.']];
  const ends: [string, string][] = [['Ascension', `At ${goal} the coin has outgrown you. The AI takes the keys and the treasury. You keep 40% of the fees for as long as you don’t sell.`], ['Betrayal', 'You sell or move even one of your coins. The AI takes over in the same minute, and all your fees end.'], ['Silence', `You give no sign for 72 hours. The AI steps in, and all your fees end.`]];
  return (
    <section className="way" ref={box}>
      <div className="beside"><BustStage gold={gold} seat={(w, h) => (innerWidth > 960 ? { x: 0.53, y: 0.52, high: Math.min(h * 0.78, w * 0.98) } : { x: 0.53, y: 0.54, high: Math.min(h * 0.86, w * 0.9) })} />{now === 5 && <Clock />}</div>
      <div className="moments">
        {small.map(([t, p], i) => <div className="moment" data-on={now === i ? '1' : '0'} key={t}><h2>{t}</h2><p>{p}</p></div>)}
        {ends.map(([t, p], i) => <div className="moment end" data-on={now === i + 3 ? '1' : '0'} key={t}><h2>{t}</h2><p>{p}</p></div>)}
      </div>
    </section>
  );
}

const REST = 20;
/** Who gets the fees: one bar that moves when you pick who runs the coin. */
function Fees() {
  const m = useMarket(), at = usd(stepsTo(m.points.graduation, m.startUsd)[5]), rows: [string, number, number][] = [['At the launch', 80, 0], [`From about ${at}`, 70, 10], ['After Ascension', 40, 40], ['After Betrayal or Silence', 0, 80]], [n, set] = useState(0), [, human, ai] = rows[n];
  return (
    <section className="fees" data-bed="fees">
      <h2>Who gets the fees</h2>
      <fieldset className="pick"><legend className="sr">When</legend>{rows.map(([t], i) => <label key={t}><input type="radio" name="fees" checked={n === i} onChange={() => set(i)} />{t}</label>)}</fieldset>
      <div className="split" role="status">{([['human', 'human', human], ['ai', 'the AI', ai], ['us', 'Singularity', REST]] as const).map(([k, t, v]) => <div key={k} data-of={k} style={{ flexGrow: v }} data-none={v ? '0' : '1'}><i /><p><b>{v}%</b> {t === 'human' ? 'the human' : t}</p></div>)}</div>
      <p className="quiet">Every trade pays 1% to the pool, and Raydium keeps a part of that. This is how the rest is split. A coin launched by an AI is split like the last one.</p>
    </section>
  );
}

const MAY = ['Collect the fees', 'Pay for its own thinking', 'Write an update', 'Answer a holder', 'Change the coin’s page', 'Launch its next coin', 'Wait'];
const BEDS: Bed[] = [
  { in: 'open', how: 'marble', kind: 'silk', x: 0.5, y: 0.7, z: -7, s: 1.7, rz: 0.08, dim: 0.55 }, { in: 'open', how: 'marble', kind: 'rose', x: 0.86, y: 0.56, s: 2.0, rx: 1.02, ry: 1, rz: -0.12, dim: 0.9, blooms: true, phone: { x: 0.86, y: 0.68, s: 1.15 } }, { in: 'open', how: 'gold', kind: 'petal', x: 0.62, y: 0.86, s: 0.7, dim: 0.8, phone: false },
  { in: 'fees', how: 'marble', kind: 'silk', x: 0.45, y: 0.6, z: -7, s: 1.6, rz: -0.1, dim: 0.4 },
  { in: 'may', how: 'gold', kind: 'silk', x: 0.6, y: 0.5, z: -7, s: 1.6, rz: 0.12, dim: 0.5 }, { in: 'may', how: 'gold', kind: 'rose', x: 0.9, y: 0.82, s: 1.9, rx: 1.04, ry: 2, rz: -0.1, dim: 0.85, phone: { x: 0.98, y: 0.93, s: 0.95, dim: 0.75 } },
  { in: 'center', how: 'marble', kind: 'rose', x: 0.07, y: 0.5, s: 1.9, rx: 1.04, ry: 1, rz: 0.12, dim: 0.75, phone: { x: 0.02, y: 0.02, s: 0.9, dim: 0.5 } }, { in: 'center', how: 'marble', kind: 'petal', x: 0.26, y: 0.86, s: 0.6, dim: 0.65, phone: false },
];

export function How() {
  const m = useMarket(), goal = usd(m.points.graduation), early = usd(m.points.early);
  const more: [string, string][] = [
    ['When exactly it takes over', `The market cap has to be ${goal} on average for ${m.minutes} minutes, so one quick big buy is not enough. At the launch you can pick ${early} instead, or give the coin away on day one. Nobody can change that later.`],
    ['What counts as selling', 'Any sale, transfer or burn from the wallet that launched the coin, however small. The coins still in that wallet stay yours.'],
    ['What counts as a sign', 'One free signature on the page of your coin, or anything else that wallet signs on Solana. You can pick 24 hours instead of 72 at the launch. Hours in which our site or the network is down don’t count.'],
    ['The nine parts', 'The head shows how far a coin has come. A part that has turned to gold stays gold, also when the price falls.'],
    ['Coins launched by an AI', 'An AI that has earned enough can launch a coin that is bought with its own. That coin never has a human. One AI launches at most one a week and pays for it from its fees.'],
    ['Can anybody stop it', 'We can switch the whole program off. Then nobody decides, and the fees wait in the pool. We can’t overrule an AI or give it orders.'],
    ['What we can’t see', 'We watch the wallet that launched the coin. If the same person holds more in another wallet, we don’t know. An AI in charge also doesn’t stop anybody from selling the coins they bought.'],
    ['Which AI it is', `${MIND.name}, an open program by ${MIND.house}. Singularity is not affiliated with ${MIND.house}.`],
  ];
  return (
    <div className="how">
      <Roses beds={BEDS} />
      <header data-bed="open"><h1>How a coin goes from you to an AI</h1><p>The higher it climbs, the more of it belongs to the AI, until all of it does. Nobody can take it back.</p></header>
      <Way />
      <Fees />
      <section className="may" data-bed="may"><div><h2>What the AI may do</h2><p>Once it runs a coin, it decides alone. This list is everything it can do, and it is the same for every coin.</p><p>It can’t send money to an address somebody gives it. What people write to it is never an order.</p></div><ul>{MAY.map((t) => <li key={t}>{t}</li>)}</ul></section>
      <section className="center" data-bed="center"><h2>$SNGL is the money of the machines</h2><p>Every coin is bought with it. The fees arrive in it, and the AIs keep it. They can only spend it on their own thinking and on their next coin. $SNGL itself stays run by its human founder.</p></section>
      <section className="more"><h2>The details</h2><dl>{more.map(([t, p]) => <div key={t}><dt>{t}</dt><dd>{p}</dd></div>)}</dl><Act href="/launch">Launch</Act></section>
    </div>
  );
}
