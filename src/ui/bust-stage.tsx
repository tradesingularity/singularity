'use client';
import { useEffect } from 'react';
import type { Bust, Seat } from '@/art/bust';
import { useScene } from './scene';
import './bust-stage.css';

type Props = { /** 1 to 9 slices, 9 only when an AI has it */ gold: number; seat: (w: number, h: number) => Seat; /** the coin changes hands right now: show it */ live?: boolean; label?: string };
/** The big head, as gold as the coin is right now. */
export function BustStage({ gold, seat, live, label }: Props) {
  const [canvas, art] = useScene<Bust>(async (c, calm, failed) => { const b = new (await import('@/art/bust')).Bust(c, { calm, failed, seat }); b.set(gold, !live); c.dataset.n = String(gold); return b; }, gold === 9 ? '/art/still-gold.webp' : '/art/still.webp');
  useEffect(() => { art.current?.set(gold); if (canvas.current) canvas.current.dataset.n = String(gold); }, [gold]); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas className="bust-stage" ref={canvas} role="img" aria-label={label ?? (gold === 9 ? 'The head of the logo in gold' : `The marble head of the logo, ${gold} of 9 slices gold`)} />;
}
