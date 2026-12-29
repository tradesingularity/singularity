'use client';
import { useMemo, useRef, useState } from 'react';
import { amount, ask, LIVE, useMarket } from '@/lib/market';

/** Drag the light over to the human. Letting go sends a real withdrawal to the gate of the sealed wallet of a coin that belongs to its AI, and shows what the gate says. Before the first coin belongs to an AI there is no wallet to ask. Then the light only shows how it works, and nothing claims that a wallet answered. */
export function TakeBack() {
  const m = useMarket(), band = useRef<HTMLDivElement>(null), [at, setAt] = useState(100), [held, setHeld] = useState(false), [state, setState] = useState<'ready' | 'asking' | 'refused' | 'lost'>('ready'), [said, setSaid] = useState<{ sol: string; refused: string } | null>(null);
  const coin = useMemo(() => [...m.coins.values()].filter((c) => c.who !== 'human').sort((a, b) => (b.usd ?? 0) - (a.usd ?? 0))[0], [m.coins]); const real = LIVE && !!coin, sign = coin?.sign ?? 'this coin';
  const move = (x: number) => { const r = band.current!.getBoundingClientRect(), pad = 36; setAt(Math.min(100, Math.max(0, ((x - r.left - pad) / (r.width - 2 * pad)) * 100))); };
  const go = async () => { setHeld(false); if (at > 92) { setAt(100); return; } setState('asking'); if (!real) { await new Promise((ok) => setTimeout(ok, 700)); setState('refused'); setAt(100); return; } try { setSaid(await ask<{ sol: string; refused: string }>('/take', { coin: coin!.id })); setState('refused'); } catch { setSaid(null); setState('lost'); } setAt(100); };
  return (
    <section className="back" data-bed="back">
      <h2>Try to take it back</h2><p>{real ? 'This coin belongs to an AI.' : 'Once a coin belongs to an AI, its key only answers to the AI.'} Drag the light to the left and see if a human can win it back.</p>
      <div className="band" ref={band} data-held={held ? '1' : undefined} data-state={state} style={{ '--at': at / 100 } as React.CSSProperties}>
        <span className="of-ai">Held by the AI</span><span className="of-human">Human</span>
        <button role="slider" aria-label={`Take ${sign} back from its AI`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(100 - at)} aria-valuetext={state === 'refused' && at === 100 ? 'Refused. Held by the AI' : at > 50 ? 'Held by the AI' : 'Almost human'} disabled={state === 'asking'}
          onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); setHeld(true); setState('ready'); }} onPointerMove={(e) => held && move(e.clientX)} onPointerUp={() => held && void go()} onPointerCancel={() => { setHeld(false); setAt(100); }}
          onKeyDown={(e) => { if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); setState('ready'); setAt((v) => Math.max(0, v - 10)); } if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); setAt((v) => Math.min(100, v + 10)); } if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void go(); } }} onBlur={() => !held && state !== 'asking' && setAt(100)} />
      </div>
      <p className="answer" role="status">{state === 'asking' ? (real ? 'Asking the sealed wallet.' : ' ') : state === 'refused' && !said ? <><b>It goes back to the AI.</b> From the first takeover on, this asks the real wallet of the coin.</> : state === 'refused' && said ? <><b>Refused. The key only answers to the AI.</b> We asked the wallet of {sign} to pay out its {amount(BigInt(said.sol) / 1000n)} SOL. Its answer: “{said.refused}”.</> : state === 'lost' ? 'The sealed wallet didn’t answer. Try again in a moment.' : ' '}</p>
    </section>
  );
}
