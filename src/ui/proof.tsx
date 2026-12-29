'use client';
import { useEffect, useState } from 'react';
import { ask, exactly, HOW, LIVE, usd, useMarket, useScore, type Coin, type How } from '@/lib/market';
import { Roses, type Bed } from './roses';
import { Quiet } from './shell';
import './proof.css';

type Seal = { sealed: string; code: string; model: string; quote: string | null; canChange: string[]; cannotChange: string[] };
const NO = ['Get the key of the coin back', 'Undo the takeover', 'Change how the fees are split', 'Send the coin’s money to anybody', 'Give the AI orders by writing to it'];
const YES = ['Sell the coins they own. For the one who launched it, that ends their share of the fees', 'We can switch the whole program off. Then nobody decides, and the fees wait in the pool', 'We choose the two services through which the AI reads Solana. When they disagree, it does nothing', 'We can bring out a new version, but only for new coins (in development)'];
const WHY: Record<How, (c: Coin) => string> = { ascension: (c) => `The market cap was ${usd(c.crossed!.usd)} on average for ten minutes.`, betrayal: () => 'The wallet that launched it sold or moved some of its coins.', silence: (c) => `The human gave no sign for ${c.silent} hours.`, dayone: () => 'The human gave it away in the launch itself.', born: () => 'It never had a human.' };
const BEDS: Bed[] = [
  // the sealed key: a golden rose that stays almost closed
  { in: 'open', how: 'gold', kind: 'rose', open: 0.3, x: 0.8, y: 0.55, s: 2.5, rx: 0.98, ry: 0.4, dim: 1, phone: { x: 0.6, y: 0.8, s: 1.35 } }, { in: 'open', how: 'gold', kind: 'silk', x: 0.6, y: 0.7, z: -7, s: 1.7, rz: 0.1, dim: 0.4, phone: { dim: 0.2 } },
  { in: 'line', how: 'burn', kind: 'silk', x: 0.5, y: 0.5, z: -7, s: 1.6, rz: -0.1, dim: 0.3 }, { in: 'line', how: 'burn', kind: 'petal', x: 0.9, y: 0.25, s: 0.8, dim: 0.8, phone: false },
  { in: 'split', how: 'gold', kind: 'rose', x: 0.02, y: 0.1, s: 1.2, rx: 1.02, ry: 2, rz: 0.1, dim: 0.7, phone: { x: 0.98, y: 0.02, s: 0.75, dim: 0.5 } }, { in: 'split', how: 'marble', kind: 'rose', x: 1.02, y: 1.08, s: 1.2, rx: 1.02, ry: 1, rz: -0.12, dim: 0.6, phone: { x: 1.0, y: 1.04, s: 0.8, dim: 0.5 } },
];

/** Why nobody can take a coin back: what can be checked, and what still has to be believed. */
export function Proof() {
  const m = useMarket(), { ai } = useScore(m), [seal, setSeal] = useState<Seal | null>(null), last = ai.filter((c) => c.who === 'ai' && c.crossed).sort((a, b) => b.crossed!.at - a.crossed!.at)[0]; useEffect(() => { if (LIVE) void ask<Seal>('/seal').then(setSeal).catch(() => {}); }, []);
  const phala = seal?.sealed === 'phala';
  return (
    <div className="proof">
      <Roses beds={BEDS} />
      <header data-bed="open"><h1>Why nobody can take a coin back</h1><p>{phala ? 'The key of every coin is made inside a sealed chip and never leaves it. No human ever sees it, and that includes us.' : 'The key of every real coin will be made inside a sealed chip and never leave it. No human will ever see it, and that includes us.'}</p>{!phala && <p className="quiet">The sealed chip is in development.</p>}</header>
      <section className="line" data-bed="line">
        {last ? <><h2>Human control of {last.sign} has ended.</h2><dl><div><dt>When</dt><dd>{exactly(last.crossed!.at)}</dd></div><div><dt>Why</dt><dd>{HOW[last.how!]}. {WHY[last.how!](last)}</dd></div><div><dt>Signed by</dt><dd>The key of {last.sign}</dd></div>{last.crossed!.signature && <div><dt>On Solana</dt><dd><a href={`https://solscan.io/tx/${last.crossed!.signature}`} target="_blank" rel="noreferrer">Read the line</a></dd></div>}</dl></> : <h2 className="none">No coin has been taken over yet. The first takeover will stand here.</h2>}
        <p>Every takeover is written on Solana like this, for good. Only the key of the coin can write that line, and only once. Prices and sales are on Solana too, so anybody can check the reason. The free signatures of a human are not. Whoever wants to be sure can make a normal transaction instead.</p>{m.fake && <Quiet />}
      </section>
      <section className="sides-can" data-bed="split">
        <div className="of-ai"><h2>What no human can do any more</h2><ul>{(seal?.cannotChange ?? NO).map((t) => <li key={t}>{t}</li>)}</ul></div>
        <div className="of-human"><h2>What humans can still do</h2><ul>{(seal?.canChange ?? YES).map((t) => <li key={t}>{t}</li>)}</ul></div>
      </section>
      <section className="chip"><h2>The sealed chip</h2><div><p>It is a computer from Phala, built so that nobody can look inside while it runs, not even the person who rents it. It can prove which code is running in it. That code reads Solana, keeps the keys and signs only what the rules allow.</p><p>You have to trust that Intel and Phala built it well. Before the first takeover, this page will show the exact code in the chip and how to check it yourself.</p></div>
        <dl><div><dt>What runs now</dt><dd>{seal ? seal.code : 'Nothing yet'}</dd></div>{seal && <div><dt>AI model</dt><dd>{seal.model}</dd></div>}<div><dt>The chip</dt><dd>{phala ? 'Phala' : seal ? 'Not there yet, this is a practice stand-in' : 'In development'}</dd></div></dl></section>
    </div>
  );
}
