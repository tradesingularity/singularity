'use client';
import { useEffect, useRef, type RefObject } from 'react';
import { calmly } from '@/lib/market';
type Living = { dispose: () => void };
/** Starts a moving picture when its canvas comes close to the screen, and leaves a still one when this computer can't draw it. */
export function useScene<T extends Living>(make: (c: HTMLCanvasElement, calm: boolean, failed: (x: unknown) => void) => Promise<T | null>, still: string): [RefObject<HTMLCanvasElement | null>, RefObject<T | null>] {
  const canvas = useRef<HTMLCanvasElement>(null), art = useRef<T | null>(null);
  useEffect(() => {
    let gone = false; const c = canvas.current!, failed = (x: unknown) => { console.warn('The picture could not start:', x); art.current?.dispose(); art.current = null; c.dataset.still = '1'; c.style.background = `url(${still}) 50% 50% / contain no-repeat`; };
    const eye = new IntersectionObserver((e) => { if (!e.some((x) => x.isIntersecting)) return; eye.disconnect(); make(c, calmly(), failed).then((a) => { if (gone) a?.dispose(); else { art.current = a; c.dataset.on = '1'; } }).catch(failed); }, { rootMargin: '70% 0px' }); eye.observe(c);
    return () => { gone = true; eye.disconnect(); art.current?.dispose(); art.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return [canvas, art];
}
