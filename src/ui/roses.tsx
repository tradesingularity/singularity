'use client';
import { useEffect, useRef } from 'react';
import type { Garden, Mood, Plant } from '@/art/garden';
import { calmly } from '@/lib/market';
import './roses.css';

/** A plant and the part of the page it belongs to: the element with data-bed="in". x is a share of the screen, y a share of that part. */
export type Bed = Plant & { in: string; /** marble or gold, or marble that burns to gold while it is scrolled past */ how?: 'marble' | 'gold' | 'burn'; /** how far it is open: 0 = a bud */ open?: number; /** it opens in front of our eyes when its part of the page appears */ blooms?: boolean; /** on a phone it is different, or not there */ phone?: Partial<Plant> | false };
const c01 = (x: number) => Math.min(1, Math.max(0, x)), ease = (x: number) => x * x * (3 - 2 * x);

/** Roses, petals and silk behind the page. */
export function Roses({ beds }: { beds: Bed[] }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let gone = false, raf = 0, g: Garden | null = null, empty = false, was = ''; const born = new Map<Bed, number>(); const phone = innerWidth < 760, calm = calmly(), list = beds.filter((b) => !(phone && b.phone === false)).map((b) => ({ ...b, ...(phone && b.phone ? b.phone : {}) })) as Bed[];
    const at = (b: Bed, r: DOMRect | undefined): Mood | null => {
      if (!r) born.delete(b); else if (b.blooms && !born.has(b)) born.set(b, performance.now()); const age = b.blooms && !calm ? ease(c01((performance.now() - (born.get(b) ?? 0)) / 3200)) : 1;
      const h = innerHeight; if (!r || r.bottom < -h * 0.3 || r.top > h * 1.3) return null; const y = (r.top + b.y * r.height) / h, how = b.how ?? 'marble', reach = b.s * 0.95 + 0.5, burnt = ease(c01((0.8 - y) / 0.52));
      return { x: b.x, y, open: (b.open ?? 1) * (0.12 + 0.88 * age) * (how === 'burn' ? 0.35 + 0.65 * ease(c01((1.2 - y) / 0.7)) : 1), gold: how === 'gold' ? 20 : how === 'marble' ? -20 : (0.5 - y) * 5 - reach + 2 * reach * burnt, silk: how === 'gold' ? 1 : how === 'marble' ? 0 : c01((h * 0.5 - r.top) / h), fade: (how === 'burn' ? c01((1.25 - y) / 0.3) : 1) * c01(age * 2.5) };
    };
    void import('@/art/garden').then(({ Garden }) => {
      if (gone) return; g = new Garden(canvas.current!, list); Object.assign(window, { garden: g }); canvas.current!.dataset.on = '1'; const parts = [...new Set(list.map((b) => b.in))];
      const tick = (now: number) => {
        raf = requestAnimationFrame(tick); const r = new Map(parts.map((p) => [p, document.querySelector(`[data-bed="${p}"]`)?.getBoundingClientRect()])), moods = list.map((b) => at(b, r.get(b.in))), any = moods.some(Boolean); if (!any && empty) return; empty = !any;
        if (calm) { const now = moods.map((m) => m && `${m.y.toFixed(3)}${m.fade}`).join(); if (now === was) return; was = now; } g!.draw(calm ? 4 : now / 1000, moods, now);
      }; raf = requestAnimationFrame(tick);
    }).catch((x: unknown) => console.warn('The roses could not start:', x));
    return () => { gone = true; cancelAnimationFrame(raf); g?.dispose(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return <canvas className="roses" ref={canvas} aria-hidden="true" />;
}
