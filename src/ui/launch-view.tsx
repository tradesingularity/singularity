'use client';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { amount, ask, LIVE, stepsTo, useMarket, usd, wire } from '@/lib/market';
import { MAX_NAME, MAX_TICKER, short } from '@/lib/names';
import { purse, tickets, useWallet, type Half } from '@/lib/wallet';
import { domain } from '../../site.json';
import { Act } from './act';
import { BustStage } from './bust-stage';
import { WalletLine } from './purse';
import { Roses, type Bed } from './roses';
import './form.css';
import './launch.css';

/** The middle of a picture as a small square. */
async function square(url: string) { const i = new Image(); i.src = url; await i.decode(); const c = document.createElement('canvas'), n = Math.min(i.naturalWidth, i.naturalHeight), size = Math.min(512, n); c.width = c.height = size; c.getContext('2d')!.drawImage(i, (i.naturalWidth - n) / 2, (i.naturalHeight - n) / 2, n, n, 0, 0, size, size); return new Promise<Blob | null>((r) => c.toBlob(r, 'image/webp', 0.9)); }
type Ready = { mint: string; ticket: string; open?: boolean; transactions: string[]; costSol: string; firstBuySol: string; firstBuyOut: string };
const POINTS = ['dayone', 'early', 'graduation'] as const, STEPS = ['Get everything ready', 'Sign it', 'Open the market'];
const BEDS: Bed[] = [{ in: 'launch', how: 'gold', kind: 'silk', x: 0.45, y: 0.62, z: -7, s: 1.6, rz: 0.1, dim: 0.3, phone: { dim: 0.16 } }, { in: 'launch', how: 'gold', kind: 'petal', x: 0.965, y: 0.24, s: 0.5, dim: 0.6, phone: false },
  { in: 'born', how: 'marble', blooms: true, kind: 'rose', x: 0.12, y: 1.72, s: 1.5, rx: 1, ry: 1.2, rz: 0.1, dim: 0.85, phone: { x: 0.9, y: 1.5, s: 0.8 } }, { in: 'born', how: 'marble', blooms: true, kind: 'rose', x: 0.31, y: 1.86, z: -1.5, s: 0.95, rx: 1.1, ry: 3, dim: 0.65, phone: false }];

export function LaunchView() {
  const m = useMarket(), { wallet, sol, halves, busy } = useWallet(), [name, setName] = useState(useSearchParams().get('name')?.slice(0, MAX_NAME) ?? ''), [own, setTick] = useState<string | null>(null), [picture, setPicture] = useState(''), [at, setAt] = useState(2), [silent, setSilent] = useState<24 | 72>(72), [half, setHalf] = useState(''), [said, setSaid] = useState<{ bad?: boolean; name?: boolean; text: string } | null>(null), [run, setRun] = useState(0);
  /** what happens right now: which of the three steps, and what to do */
  const [step, setStep] = useState<{ n: number; text: string } | null>(null), [live, setLive] = useState<{ mint: string; sign: string; /** $SNGL itself: no AI ever takes it */ opener?: boolean } | null>(null), first = useRef<HTMLInputElement>(null), title = useRef<HTMLHeadingElement>(null);
  const point = POINTS[at], dayone = point === 'dayone', goal = point === 'early' ? m.points.early : m.points.graduation, tick = own ?? short(name), sign = `$${tick || 'TICKER'}`, steps = stepsTo(goal, m.startUsd), fake = m.fake ? 'fake ' : '';
  useEffect(() => { if (matchMedia('(pointer: fine)').matches) first.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => () => { if (picture) URL.revokeObjectURL(picture); }, [picture]); useEffect(() => { if (live) title.current?.focus(); }, [live]);
  // a long name gets smaller letters, so it always stays on its one line
  useLayoutEffect(() => { const e = first.current; if (!e) return; const fit = () => { e.style.fontSize = ''; const most = parseFloat(getComputedStyle(e).fontSize), wide = e.scrollWidth; if (e.value && wide > e.clientWidth + 1) e.style.fontSize = `${Math.max(24, (most * e.clientWidth) / wide - 0.5)}px`; }; fit(); void document.fonts.ready.then(fit); addEventListener('resize', fit); return () => removeEventListener('resize', fit); }, [name]);
  // picking a point plays the way there once: slice by slice, faster when the AI comes early
  useEffect(() => setSaid(null), [m.center]); // launching just opened: what was said before is no longer true
  const play = useRef(0), choose = (to: number) => {
    setAt(to); clearInterval(play.current); setRun(0); if (POINTS[to] === 'dayone' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    let k = 1; play.current = window.setInterval(() => { k++; if (k > 11) { clearInterval(play.current); setRun(0); } else setRun(Math.min(9, k)); }, POINTS[to] === 'early' ? 190 : 420);
  }; useEffect(() => () => clearInterval(play.current), []);

  /** The server prepares it, the wallet signs once, and the pool opens. */
  const real = async (f: FormData | null, old?: Half) => {
    if (!purse.now.wallet || step) return; setSaid(null); const payer = purse.now.wallet.address, going = old?.mint ?? half, called = old ? `$${old.ticker}` : sign; let mint = going, sent = false; const opener = !m.center;
    const open = () => { setHalf(''); setLive({ mint, sign: called, opener }); void purse.refresh().catch(() => {}); };
    try {
      setStep({ n: 0, text: 'This takes a few seconds.' }); let l: Ready;
      const again = async (mint: string) => { const v = await ask<Ready>(`/launch/${mint}`, { payer, ticket: tickets.of(mint) }); if (!v.open) tickets.keep(mint, v.ticket); return v; };
      const costs = () => `It costs ${(+l.costSol).toFixed(2)} ${fake}SOL${+l.firstBuySol ? `, plus ${+l.firstBuySol} ${fake}SOL for your first buy (about ${amount(l.firstBuyOut)} ${called}, 5% less at worst)` : ''}.`;
      if (going || !f) l = await again(going);
      else {
        let file = ''; if (picture) { const b = await square(picture); if (b) file = (await ask<{ picture: string }>('/picture', b)).picture; }
        const text = (k: string) => String(f.get(k) ?? '').trim(); l = await ask<Ready>('/launch', { payer, name: name.trim(), ticker: sign.slice(1), parent: m.center, picture: file, firstBuySol: text('first').replace(',', '.') || '0', about: '', x: text('x'), site: text('site'), point, mission: text('mission'), silent }); tickets.keep(l.mint, l.ticket);
      }
      mint = l.mint; let r: { coin: unknown }, news = ''; const promised = l.firstBuyOut;
      // Launching takes some seconds. When the price moved a little in between, it goes on with the new one: one more signature, nothing to press. When it moved a lot, it stops and says so
      for (let round = 1; ; round++) {
        if (l.open) return open(); let signed = false;
        setStep({ n: 1, text: `${news}${costs()} ${m.fake ? 'Your test wallet signs by itself.' : round > 1 ? 'Please sign once more in your wallet.' : 'Say yes in your wallet.'}` });
        try { r = await purse.send<{ coin: unknown }>(l.transactions, () => { signed = sent = true; setStep({ n: 2, text: 'Solana is writing it down.' }); }, () => setStep({ n: 2, text: 'The line broke. We are checking what happened, please wait.' })); break; } catch (x) {
          if (round > 1 && !signed) throw new Error(`The price moved, so ${called} is not open yet. Press the button to go on.`); if (!(x as { moved?: boolean }).moved || round === 3) throw x;
          setStep({ n: 0, text: 'The price moved a little. Getting the new one.' }); l = await again(mint); if (l.open) continue; const now = `${amount(l.firstBuyOut)} ${called} instead of ${amount(promised)}`;
          if (BigInt(l.firstBuyOut) * 10n < BigInt(promised) * 9n) throw new Error(`The price jumped. Your first buy would now get about ${now}. Press the button to take that, or wait until it calms down.`); news = `The price moved: you now get about ${now}. `;
        }
      }
      if (!r.coin) throw new Error('It went through, but the market does not show it yet. Look again in a minute.'); wire.add(r.coin); open();
    } catch (x) { const text = (x as Error).message; if (sent && !old) setHalf(mint); else if (/fresh one|no such launch/.test(text)) { setHalf(''); void purse.refresh().catch(() => {}); } setSaid({ bad: true, name: /\bname\b/i.test(text), text }); } finally { setStep(null); }
  };
  const launch = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault(); if (step || live) return; if (!name.trim()) { setSaid({ bad: true, name: true, text: 'Give it a name first.' }); first.current?.focus(); return; }
    if (!LIVE || m.state !== 'ready') return setSaid({ bad: true, text: 'The market can’t be reached right now. It tries again by itself.' });
    const f = new FormData(e.currentTarget), need = m.launchSol + (Number(String(f.get('first') ?? '').replace(',', '.')) || 0);
    if (m.fake && !wallet) try { await purse.practice(); } catch (x) { return setSaid({ bad: true, text: (x as Error).message }); }
    if (!purse.now.wallet || purse.now.sol < need) return purse.show(need); void real(f);
  };
  /** started before, maybe on another day, and still not open */
  const left = halves.filter((h) => h.mint !== half).slice(0, 2), gold = live && !dayone ? 1 : dayone ? 9 : run ? Math.min(8.7, run) : 1, price = `about ${m.launchSol.toFixed(2)} ${fake}SOL`;
  const deal = live?.opener ? 'You run it. No AI ever takes this one over.' : dayone ? 'The AI runs it from the first second. You get 40% of the fees for as long as you never sell.' : run ? `At a market cap of ${usd(steps[run - 1])}` : `You run it until a market cap of ${usd(goal)}. Sell, or vanish for ${silent} hours, and the AI takes it for good.`;
  const share = live ? `https://x.com/intent/post?text=${encodeURIComponent(`I launched ${live.sign} on Singularity. ${dayone ? 'An AI runs it from the first second.' : `At ${usd(goal)} an AI takes it over for good.`}`)}&url=${encodeURIComponent(`https://${domain}/coin/${live.mint}`)}` : '';
  return (
    <div className="launch" data-bed="launch" data-state={live ? 'live' : step ? 'busy' : 'form'}>
      <Roses beds={BEDS} /><div className="stage"><BustStage gold={gold} live seat={(w, h) => (w < 760 ? { x: 0.52, y: 0.56, high: Math.min(h * 0.86, w * 0.9) } : { x: 0.52, y: 0.45, high: Math.min(h * 0.62, w * 0.92) })} /></div>
      <form onSubmit={(e) => void launch(e)} noValidate hidden={!!step || !!live}>
        <h1 className="sr">Launch a coin</h1>
        <label className="name"><span className="legend">Name your coin</span><input ref={first} value={name} maxLength={MAX_NAME} placeholder="Your coin" onChange={(e) => { setName(e.target.value); if (said?.name) setSaid(null); }} autoComplete="off" spellCheck={false} aria-invalid={!!said?.name} /></label>
        <label className="tick"><span className="sr">Ticker</span><i aria-hidden="true">$</i><input value={tick} placeholder="TICKER" style={{ width: `${Math.max(6, tick.length) * 0.92 + 0.3}em` }} onChange={(e) => setTick(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, MAX_TICKER))} autoComplete="off" spellCheck={false} /></label>
        <div className="what">
          <label className="photo" data-has={picture ? '1' : '0'}>{picture ? <img src={picture} alt="Your picture" /> : <span>Add a picture</span>}<input type="file" accept="image/*" aria-label="Picture" onChange={(e) => { const f = e.target.files?.[0]; if (f) setPicture(URL.createObjectURL(f)); }} /></label>
          <label className="field"><span>Its mission</span><input name="mission" maxLength={120} placeholder={name.trim() ? `Make ${name.trim()} famous` : 'What its AI should do'} autoComplete="off" /></label>
        </div>
        <fieldset className="when" style={{ ['--at' as string]: at }}><legend className="legend">The AI takes over</legend><div>{[['Day one', 'at the launch'], ['Early', `at ${usd(m.points.early)}`], ['Graduation', `at ${usd(m.points.graduation)}`]].map(([a, b], i) => <label key={a}><input type="radio" name="when" checked={at === i} onChange={() => choose(i)} />{a}<small>{b}</small></label>)}</div></fieldset>
        <fieldset className="quiet-for" disabled={dayone}><legend className="legend">If you’re silent, it takes over after</legend><div className="pick">{([24, 72] as const).map((h) => <label key={h}><input type="radio" name="silent" checked={!dayone && silent === h} onChange={() => setSilent(h)} />{h} hours</label>)}</div></fieldset>
        <details><summary>Links and your first buy</summary><div><label className="field"><span>X</span><input name="x" placeholder="x.com/yourcoin" autoComplete="off" spellCheck={false} /></label><label className="field"><span>Website</span><input name="site" placeholder="yourcoin.com" autoComplete="off" spellCheck={false} /></label><label className="field"><span>Buy for, in SOL</span><input name="first" inputMode="decimal" placeholder="0" autoComplete="off" /></label></div></details>
        {LIVE && left.map((h) => <p className="said" key={h.mint}>You started ${h.ticker}, but it isn’t open yet. <button type="button" className="link" onClick={() => void real(null, h)}>Finish it</button></p>)}
        <div className="go"><Act type="submit" busy={busy}>{half ? 'Finish the launch' : 'Launch'}</Act><p className="said" role="status" data-bad={said?.bad ? '1' : '0'}>{said?.text ?? (m.launchSol ? `Costs ${price}` : ' ')}</p></div>
        <WalletLine />
      </form>
      {step && <section className="steps" aria-live="polite"><h2>Launching {sign}</h2><ol>{STEPS.map((s, i) => <li key={s} data-is={i < step.n ? 'done' : i === step.n ? 'now' : 'next'}>{s}{i === step.n && <><p>{step.text}</p><span className="waits" /></>}</li>)}</ol></section>}
      {live && <section className="born" data-bed="born"><h2 ref={title} tabIndex={-1}>{live.sign} is live</h2><p>{live.opener ? 'Launching is open for everybody now. This coin stays run by you.' : dayone ? 'It belongs to its AI from the first second. You get 40% of the fees for as long as you never sell.' : `You run it and you earn from it. One part of it already belongs to the machine, and at ${usd(goal)} the AI takes the rest.`}</p><div className="go"><a className="act" href={share} target="_blank" rel="noreferrer">Share it on X</a><Link className="link" href={`/coin/${live.mint}`}>Open its page</Link></div></section>}
      <div className="under"><p className="sign" data-empty={tick ? undefined : '1'} style={{ ['--n' as string]: Math.max(7, sign.length) }}>{picture && <img src={picture} alt="" />}{sign}</p><p className="deal" aria-live="polite">{deal}</p></div>
    </div>
  );
}
