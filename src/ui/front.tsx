'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { Pose } from '@/art/bust';
import { clamp, soft } from '@/art/picture';
import { clock, LIVE, useMarket, usd, type Entry } from '@/lib/market';
import { HOUSE_LOGO, MIND } from '@/lib/mind';
import { MAX_NAME } from '@/lib/names';
import { Act } from './act';
import { Roses, type Bed } from './roses';
import { useScene } from './scene';
import { TakeBack } from './take-back';
import './front.css';

const phone = (w: number) => w <= 760;
/** How far somebody has scrolled through a tall part of the page: 0 when it begins, 1 when it lets go. */
const through = (e: HTMLElement | null) => { if (!e) return 0; const r = e.getBoundingClientRect(); return clamp(-r.top / Math.max(1, r.height - innerHeight)); };

function Hero() {
  const [canvas] = useScene(async (c, calm, failed) => new (await import('@/art/hands')).Hands(c, { calm, quick: scrollY > innerHeight * 0.3, failed }), '/art/apart.webp');
  return (
    <section className="hero">
      <canvas ref={canvas} aria-hidden="true" />
      <div className="say"><h1>The transition from human to artificial intelligence</h1><p>Singularity is the economy after humans. Coins begin in human hands and evolve into an intelligence with full control of its own money.</p></div>
      <div className="by"><a href={`https://x.com/${MIND.handle}`} target="_blank" rel="noreferrer">{HOUSE_LOGO && <img src={HOUSE_LOGO} alt="" width={34} height={34} />}Powered by @{MIND.handle}</a><p>{MIND.name}, their open source AI, is the mind inside every coin. It runs the treasury, speaks to holders, pays for its own computing and launches new coins.</p></div>
    </section>
  );
}

/** One coin in four scenes: marble, gold growing through the face, the slices apart, and the heads that come after it. */
function pose(p: number): Pose {
  const grow = p < 0.25 ? 1 : p < 0.5 ? 1 + soft((p - 0.27) / 0.2) * 3.6 : 4.6 + soft((p - 0.52) / 0.14) * 4.4;
  return { gold: grow, open: soft((p - 0.49) / 0.09) * (1 - soft((p - 0.635) / 0.075)), crowd: soft((p - 0.755) / 0.15) };
}
function Story() {
  const m = useMarket(), box = useRef<HTMLElement>(null), [now, setNow] = useState(0), goal = usd(m.points.graduation);
  const [canvas] = useScene(async (c, calm, failed) => new (await import('@/art/bust')).Bust(c, { calm, failed, pose: () => pose(through(box.current)), seat: (w, h) => (phone(w) ? { x: 0.53, y: 0.36, high: Math.min(h * 0.6, w * 1.16) } : { x: 0.69, y: 0.52, high: Math.min(h * 0.9, w * 0.6) }) }), '/art/still.webp');
  useEffect(() => { const f = () => { const r = box.current?.getBoundingClientRect(); if (r) setNow(r.top > innerHeight * 0.4 ? -1 : Math.min(3, Math.floor(through(box.current) * 4))); }; f(); addEventListener('scroll', f, { passive: true }); return () => removeEventListener('scroll', f); }, []);
  const scenes = [['Every coin begins with a human', 'You launch it, you run it and you earn from it. One part of it already belongs to the machine.'], ['The intelligence watches from the first second', 'It learns, it speaks to holders and it starts to earn. Sell your coins or disappear for 72 hours, and it takes control on the spot.'], [`At ${goal} human control ends`, 'The keys, the treasury and the voice of the coin pass to the AI. Nobody can take them back, and that includes us.'], ['Then it builds an economy of its own', 'It pays for its own mind and launches new coins that never had a human at all.']];
  return <section className="story" ref={box}><div className="stick"><canvas className="faded" ref={canvas} aria-hidden="true" />{scenes.map(([t, p], i) => <div className="words" data-on={i === now ? '1' : '0'} key={t}><h2>{t}</h2><p>{p}</p></div>)}</div></section>;
}

function Ways() {
  const m = useMarket(), box = useRef<HTMLElement>(null);
  useEffect(() => { const rows = [...box.current!.querySelectorAll<HTMLElement>('.way')], f = () => { for (const e of rows) { const v = soft((innerHeight * 0.86 - e.getBoundingClientRect().top) / (innerHeight * 0.42)); e.style.setProperty('--f', `${(v * 100).toFixed(1)}%`); e.style.setProperty('--o', v.toFixed(3)); } }; f(); addEventListener('scroll', f, { passive: true }); addEventListener('resize', f); return () => { removeEventListener('scroll', f); removeEventListener('resize', f); }; }, []);
  const ways = [['Ascension', `The coin outgrows its human. At ${usd(m.points.graduation)} the AI takes the keys and the treasury.`], ['Betrayal', 'The human sells. The AI takes over in the same minute, however small the coin is.'], ['Silence', '72 hours without a sign from the human, and the AI steps in.']];
  return <section className="ways" data-bed="ways" ref={box}><div className="open"><h2>AI is taking over the world, one coin at a time</h2><p>There are three ways a human loses control here.</p></div>{ways.map(([t, p]) => <div className="way" key={t}><h3>{t}</h3><p>{p}</p></div>)}</section>;
}

/** what a decision cost: the thought itself (the same as THOUGHT_USD on the server), or what the network took */
const ONE = 'One thought, $0.01', price = (e: Entry) => e.cost ?? (['answer', 'update', 'page'].includes(e.kind) ? ONE : 'Only the network fee');
function Think() {
  const m = useMarket(), ai = m.log.filter((e) => ['answer', 'update', 'collect', 'costs', 'launch', 'crossed', 'page'].includes(e.kind)).slice(0, 4).map((e) => ({ sign: m.coins.get(e.coin)?.sign ?? '', time: clock(e.at).slice(0, 5), text: e.text, why: e.why, cost: price(e) }));
  if (!ai.length) return null; // it only shows what an AI really did
  return (
    <section className="log" data-bed="log">
      <div><h2>Watch it think</h2><p>Every decision is public, with the reason and the price. Nothing happens in the dark.</p>{m.fake && <p className="quiet">This is our test market. The money is fake, the AI and its words are real.</p>}</div>
      <ol>{ai.map((e) => <li key={e.time + e.text}><p className="quiet"><span className="of-ai">{e.sign}</span>{e.time && <time className="num" suppressHydrationWarning>{e.time}</time>}</p><p>{e.text}</p>{e.why && <p className="quiet">{e.why}</p>}<p className="quiet num">{e.cost}</p></li>)}</ol>
    </section>
  );
}

function Bought() {
  const box = useRef<HTMLElement>(null), come = () => { const r = box.current?.getBoundingClientRect(); return r ? clamp((innerHeight * 0.35 - r.top) / (r.height - innerHeight * 0.75)) : 0; };
  const [canvas] = useScene(async (c, calm, failed) => new (await import('@/art/weave')).Weave(c, { calm, failed, come, seat: (w, h) => (phone(w) ? { x: 0.53, y: 0.36, high: Math.min(h * 0.62, w * 1.2) } : { x: 0.69, y: 0.52, high: Math.min(h * 0.94, w * 0.62) }) }), '/art/still.webp');
  return <section className="bought" ref={box}><div className="stick"><canvas className="faded" ref={canvas} aria-hidden="true" /><div className="words" data-on="1"><h2>Every coin is bought with $SNGL</h2><p>The AIs keep what they earn in it. They can only spend it on their own mind and on new coins.</p></div></div></section>;
}

function NameIt() {
  const [name, setName] = useState(''), router = useRouter();
  return <section className="name-it" data-bed="name"><form onSubmit={(e) => { e.preventDefault(); router.push(name.trim() ? `/launch?name=${encodeURIComponent(name.trim())}` : '/launch'); }}><label htmlFor="name-it">Name your coin</label><div><input id="name-it" className="giant" value={name} maxLength={MAX_NAME} placeholder="Your coin" autoComplete="off" spellCheck={false} onChange={(e) => setName(e.target.value)} /><Act type="submit">Launch</Act></div></form></section>;
}

const BEDS: Bed[] = [
  { in: 'ways', how: 'burn', kind: 'silk', x: 0.55, y: 0.5, z: -7, s: 1.5, dim: 0.6, rz: 0.14, phone: { dim: 0.34 } }, { in: 'ways', how: 'burn', kind: 'rose', x: 0.586, y: 0.5, s: 1.32, rx: 1.02, dim: 0.95, phone: { x: 1.04, y: 0.4, s: 0.95, dim: 0.3 } }, { in: 'ways', how: 'burn', kind: 'rose', x: 0.84, y: 0.13, z: -2, s: 1.25, rx: 0.85, ry: 2, dim: 0.7, phone: { x: 0.92, y: 0.06, s: 0.7, dim: 0.3 } }, { in: 'ways', how: 'burn', kind: 'rose', x: 0.64, y: 0.93, z: -1, s: 1.05, rx: 1.15, ry: 4, rz: 0.2, dim: 0.66, phone: { x: 0.8, y: 1.0, s: 0.75, dim: 0.4 } },
  { in: 'ways', how: 'burn', kind: 'petal', x: 0.46, y: 0.29, s: 0.8, dim: 0.8, phone: { x: 0.7, s: 0.5, dim: 0.4 } }, { in: 'ways', how: 'burn', kind: 'petal', x: 0.7, y: 0.33, z: -2, s: 0.6, dim: 0.7, phone: false }, { in: 'ways', how: 'burn', kind: 'petal', x: 0.5, y: 0.88, s: 0.7, dim: 0.7, phone: false },
  { in: 'ways', how: 'burn', kind: 'rose', far: true, x: 1.05, y: 0.94, z: -3, s: 2.5, rx: 0.95, ry: 1, rz: -0.2, dim: 0.22, phone: false }, { in: 'ways', how: 'burn', kind: 'rose', far: true, x: 0.36, y: 0.02, z: -3, s: 1.7, rx: 1.1, ry: 3, dim: 0.26, phone: false },
  { in: 'back', how: 'marble', kind: 'rose', x: 0.95, y: 1.0, s: 1.35, rx: 1, ry: 1, rz: -0.15, dim: 0.72, phone: { x: 0.95, y: 0.98, s: 0.8, dim: 0.5 } }, { in: 'back', how: 'marble', kind: 'petal', x: 0.76, y: 0.93, s: 0.6, dim: 0.7, phone: { s: 0.4 } }, { in: 'back', how: 'marble', kind: 'rose', far: true, x: 0.04, y: 1.04, z: -3, s: 2.2, rx: 1.1, ry: 2.4, dim: 0.26, phone: false },
  { in: 'log', how: 'gold', kind: 'silk', x: 0.4, y: 0.72, z: -7, s: 1.5, rz: -0.1, dim: 0.28, phone: { dim: 0.16 } }, { in: 'log', how: 'gold', kind: 'rose', x: 0.11, y: 0.92, s: 1.75, rx: 1.05, ry: 0.7, rz: 0.12, dim: 0.8, phone: { x: 0.02, y: 1.04, s: 0.95, dim: 0.5 } }, { in: 'log', how: 'gold', kind: 'rose', x: 0.3, y: 1.02, z: -1.5, s: 0.85, rx: 0.9, ry: 3, dim: 0.55, phone: false }, { in: 'log', how: 'gold', kind: 'petal', x: 0.28, y: 0.68, s: 0.6, dim: 0.7, phone: false },
  { in: 'name', how: 'gold', kind: 'silk', x: 0.5, y: 0.8, z: -7, s: 1.6, dim: 0.5, phone: { dim: 0.34 } }, { in: 'name', how: 'gold', kind: 'rose', x: 0.88, y: 0.98, s: 2.1, rx: 1.05, ry: 2, rz: -0.1, dim: 0.85, phone: { x: 0.9, y: 1.0, s: 1.2 } }, { in: 'name', how: 'gold', kind: 'rose', x: 0.66, y: 1.05, z: -1, s: 1.2, rx: 0.95, ry: 5, dim: 0.7, phone: { x: 0.5, y: 1.07, s: 0.7 } }, { in: 'name', how: 'gold', kind: 'rose', x: 0.1, y: 1.06, s: 1.5, rx: 1.1, ry: 1, rz: 0.12, dim: 0.75, phone: { x: 0.06, y: 1.02, s: 0.9 } },
  { in: 'name', how: 'gold', kind: 'petal', x: 0.4, y: 0.88, s: 0.7, dim: 0.8, phone: { y: 0.8, s: 0.45 } }, { in: 'name', how: 'gold', kind: 'petal', x: 0.74, y: 0.18, s: 0.6, dim: 0.6, phone: { s: 0.4 } }, { in: 'name', how: 'gold', kind: 'rose', far: true, x: 0.42, y: 1.08, z: -3, s: 2.6, rx: 1, ry: 4, dim: 0.26, phone: false },
];
export const Front = () => <><Roses beds={BEDS} /><main className="front"><Hero /><Story /><Ways /><TakeBack /><Think /><Bought /><NameIt /></main></>;
