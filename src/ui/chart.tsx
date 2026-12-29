'use client';
import { useEffect, useMemo, useRef, useState } from 'react';
import { ask, clock, day, LIVE, usd, type Coin } from '@/lib/market';
import './chart.css';

type Point = { at: number; usd: number };
/** The market cap since the launch: marble while a human runs the coin, gold from the moment the AI has it. The gold line above is where it takes over. */
export function Chart({ coin }: { coin: Coin }) {
  const box = useRef<HTMLDivElement>(null), [{ w, high }, setSize] = useState({ w: 0, high: 0 }), [old, setOld] = useState<Point[] | null>(null), [over, setOver] = useState<Point | null>(null);
  useEffect(() => { const o = new ResizeObserver(([e]) => setSize({ w: Math.round(e.contentRect.width), high: Math.round(e.contentRect.height) })); o.observe(box.current!); return () => o.disconnect(); }, []);
  useEffect(() => { let gone = false; setOld(null); void ask<Point[]>(`/chart/${coin.id}`).then((p) => { if (!gone) setOld(p); }).catch(() => { if (!gone) setOld([]); }); return () => { gone = true; }; }, [coin.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const points = useMemo(() => (coin.usd && old ? [...old, { at: Math.max(old.at(-1)?.at ?? 0, Date.now()), usd: coin.usd }] : old ?? []), [old, coin.usd]);
  if (points.length < 2) return <div className="chart" ref={box}><p className="quiet">{old ? 'The chart starts with the first trades.' : 'Loading the chart.'}</p></div>;
  // spread by multiples: from $5,000 to $10,000 is as high as from $10,000 to $20,000
  const top = 30, low = 28, right = 10, human = coin.who === 'human', goal = human ? coin.point : 0, most = Math.max(goal, ...points.map((p) => p.usd)) * 1.1, least = Math.min(...points.map((p) => p.usd)) * 0.9, from = points[0].at, to = points.at(-1)!.at;
  const X = (at: number) => ((at - from) / Math.max(1, to - from)) * (w - right), Y = (v: number) => top + (1 - Math.log(v / least) / Math.log(most / least)) * (high - top - low), path = (p: Point[]) => p.map((q, i) => `${i ? 'L' : 'M'}${X(q.at).toFixed(1)} ${Y(q.usd).toFixed(1)}`).join(''), under = (p: Point[]) => (p.length ? `${path(p)}L${X(p.at(-1)!.at).toFixed(1)} ${high - low}L${X(p[0].at).toFixed(1)} ${high - low}Z` : '');
  const turn = coin.crossed && coin.how !== 'dayone' && coin.who === 'ai' ? coin.crossed.at : human ? Infinity : 0, before = points.filter((p) => p.at <= turn), after = points.filter((p) => p.at >= turn), joint = before.length && after.length ? [before.at(-1)!, ...after] : after, last = points.at(-1)!, when = (at: number) => `${day(at).replace(/ \d+$/, '')}${to - from < 4 * 864e5 ? `, ${clock(at).slice(0, 5)}` : ''}`;
  const look = (e: React.PointerEvent) => { const r = e.currentTarget.getBoundingClientRect(), at = from + ((e.clientX - r.left) / (w - right)) * (to - from); setOver(points.reduce((a, b) => (Math.abs(b.at - at) < Math.abs(a.at - at) ? b : a))); }, end = !!turn && turn < Infinity && X(turn) > w * 0.62;
  return (
    <div className="chart" ref={box}>
      {w > 0 && high > 60 && <svg width={w} height={high} role="img" aria-label={`Market cap of ${coin.sign} since ${day(from)}: from ${usd(points[0].usd)} to ${usd(last.usd)} now`} onPointerMove={look} onPointerDown={look} onPointerLeave={() => setOver(null)}>
        <defs>{(['man', 'mind'] as const).map((k) => <linearGradient key={k} id={`under-${k}`} x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={k === 'man' ? '#efe9e0' : '#ffb14f'} stopOpacity="0.17" /><stop offset="1" stopColor={k === 'man' ? '#efe9e0' : '#ffb14f'} stopOpacity="0" /></linearGradient>)}</defs>
        <line className="ground" x1={0} x2={w} y1={high - low} y2={high - low} />{goal > 0 && <g className="goal"><line x1={0} x2={w} y1={Y(goal)} y2={Y(goal)} /><text x={0} y={Y(goal) - 9}>{usd(goal)}, the AI takes over</text></g>}
        <path fill="url(#under-man)" d={under(before)} /><path fill="url(#under-mind)" d={under(joint)} /><path className="of-man" d={path(before)} /><path className="of-mind" d={path(joint)} />
        {turn > 0 && turn < Infinity && <g className="goal"><line x1={X(turn)} x2={X(turn)} y1={top - 14} y2={high - low} /><text x={X(turn) + (end ? -10 : 10)} y={top - 4} textAnchor={end ? 'end' : 'start'}>The AI took over</text></g>}
        <circle className={last.at >= turn ? 'of-mind' : 'of-man'} cx={X(last.at)} cy={Y(last.usd)} r={4.5} />
        <text x={0} y={high - 6}>{when(from)}</text><text x={w} y={high - 6} textAnchor="end">Now</text>
        {over && <g className="over"><line x1={X(over.at)} x2={X(over.at)} y1={top} y2={high - low} /><circle cx={X(over.at)} cy={Y(over.usd)} r={5} /></g>}
      </svg>}
      {over && <p className="tip num" style={X(over.at) > w * 0.6 ? { right: w - X(over.at) + 14, textAlign: 'right' } : { left: X(over.at) + 14 }}>{usd(over.usd)}<small>{day(over.at).replace(/ \d+$/, '')}, {clock(over.at).slice(0, 5)}</small></p>}
    </div>
  );
}
