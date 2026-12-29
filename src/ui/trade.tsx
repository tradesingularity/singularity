'use client';
import { useEffect, useRef, useState } from 'react';
import { amount, ask, signs, useMarket, wayTo, type Coin } from '@/lib/market';
import { purse, useWallet } from '@/lib/wallet';
import { Act } from './act';
import { WalletLine } from './purse';
import './form.css';
import './trade.css';

type Quote = { out: string; minOut: string; feeSol: string; perCoin: { mint: string; priceBefore: number; priceAfter: number }[] };
const units = (text: string) => { const p = /^(\d{0,9})(?:[.,](\d{0,9}))?$/.exec(text.trim()); return p ? BigInt(p[1] || 0) * 1_000_000_000n + BigInt((p[2] ?? '').padEnd(9, '0') || 0) : 0n; }, plain = (n: number) => (n >= 1 ? n.toFixed(2) : n.toPrecision(2)).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '');
const move = (a: number, b: number) => { const p = (b / a - 1) * 100; return `${p >= 0 ? '+' : '−'}${Math.abs(p).toFixed(Math.abs(p) < 10 ? 1 : 0)}%`; }, typed = /^\d{0,9}([.,]\d{0,9})?$/;
const Pay = ({ text, set, unit }: { text: string; set: (t: string) => void; unit: string }) => <><label className="pay"><span className="sr">How much SOL</span><input inputMode="decimal" value={text} onChange={(e) => { if (typed.test(e.target.value)) set(e.target.value); }} /><span>{unit}</span></label><div className="some" role="group" aria-label="Amounts">{['0.1', '0.5', '1', '5'].map((x) => <button type="button" key={x} aria-pressed={text === x} onClick={() => set(x)}>{x}</button>)}</div></>;

/** Buy or sell a coin in one click. The server works out the way and the price, the wallet signs once. */
export function Trade({ coin }: { coin: Coin }) {
  const m = useMarket(), { wallet, sol, coins, busy } = useWallet(), held = BigInt(coins[coin.id] ?? 0), [side, setSide] = useState<'buy' | 'sell'>('buy'), [text, setText] = useState('0.5'), [part, setPart] = useState(100), [got, setGot] = useState<{ key: string; q: Quote } | null>(null), [fresh, setFresh] = useState(0), [copied, setCopied] = useState(false), [said, setSaid] = useState<{ bad?: boolean; text: string } | null>(null), [step, setStep] = useState(''), turn = useRef(0), fake = m.fake ? 'fake ' : '';
  const selling = side === 'sell', size = selling ? (held * BigInt(part)) / 100n : units(text), way = wayTo(m, coin.id), prices = way.map((c) => (c.usd ?? 0).toFixed(1)).join();
  // the price on the screen counts only for exactly this amount
  const key = `${coin.id} ${selling} ${size}`, quote = got?.key === key ? got.q : null, twins = [...m.coins.values()].filter((c) => c.id !== coin.id && (c.sign === coin.sign || c.name.toLowerCase() === coin.name.toLowerCase())).length;
  useEffect(() => { setSaid(null); setSide('buy'); setCopied(false); purse.see(coin.id); }, [coin.id]);
  useEffect(() => {
    const me = ++turn.current; if (size <= 0n) return;
    const t = setTimeout(() => ask<Quote>('/quote', { coin: coin.id, side: selling ? 'sell' : 'buy', amount: size.toString() }).then((q) => { if (me === turn.current) setGot({ key, q }); }).catch((x: Error) => { if (me === turn.current) { setGot(null); setSaid({ bad: true, text: x.message }); } }), 260); return () => clearTimeout(t);
  }, [coin.id, selling, size, prices, fresh]); // eslint-disable-line react-hooks/exhaustive-deps
  const go = async () => {
    if (step) return; setSaid(null); if (!wallet) { if (m.fake) void purse.practice().catch((x: Error) => setSaid({ bad: true, text: x.message })); else purse.show(selling ? 0 : Number(size) / 1e9); return; }
    if (!selling && Number(size) / 1e9 > sol) return purse.show(Number(size) / 1e9); if (!quote) return; setStep(m.fake ? 'Sending it to Solana' : 'Say yes in your wallet');
    try {
      // it asks for no less than what the page promised
      const t = await ask<Quote & { transaction: string }>('/trade', { payer: wallet.address, coin: coin.id, side: selling ? 'sell' : 'buy', amount: size.toString(), atLeast: quote.minOut }), r = await purse.send<{ sol?: string; tokens?: string }>([t.transaction], () => setStep('Sending it to Solana'), () => setStep('The line broke, checking'));
      // without the real numbers, for example because the network was slow to tell them, it is what the page worked out before
      const about = (selling ? r.sol : r.tokens) ? '' : 'about '; setSaid({ text: selling ? `Sold. You got ${about}${plain(Number(r.sol ?? t.out) / 1e9)} ${fake}SOL.` : `Bought. You got ${about}${amount(r.tokens ?? t.out)} ${coin.sign}.` });
    } catch (x) { setSaid({ bad: true, text: (x as Error).message }); setFresh((n) => n + 1); } finally { setStep(''); }
  };
  const steps = signs(m, coin.id), names = quote?.perCoin.map((p) => `${m.coins.get(p.mint)?.sign ?? ''} ${move(p.priceBefore, p.priceAfter)}`).join(', '), none = selling && held === 0n;
  return (
    <div className="trade" aria-label={`Buy or sell ${coin.sign}`} role="group">
      <div className="sides" role="group" aria-label="Buy or sell">{(['buy', 'sell'] as const).map((s) => <button type="button" key={s} aria-pressed={side === s} onClick={() => { setSide(s); setSaid(null); }}>{s === 'buy' ? 'Buy' : 'Sell'}</button>)}</div>
      {selling ? <><p className="pay"><b className="num">{amount(size)}</b><span>{coin.sign}</span></p><div className="some" role="group" aria-label="How much to sell">{[25, 50, 100].map((p) => <button type="button" key={p} aria-pressed={part === p} disabled={none} onClick={() => setPart(p)}>{p === 100 ? 'All' : `${p}%`}</button>)}</div></> : <Pay text={text} set={(t) => { setText(t); setSaid(null); }} unit={`${fake}SOL`} />}
      <p className="get">{none ? (wallet ? `You have no ${coin.sign} to sell.` : 'Connect your wallet to sell.') : quote ? <>You get about <b className="num">{selling ? `${plain(Number(quote.out) / 1e9)} ${fake}SOL` : `${amount(quote.out)} ${coin.sign}`}</b></> : size > 0n && !said?.bad ? 'Getting the price' : ' '}</p>
      <Act wide onClick={() => void go()} busy={!!step || busy} disabled={none ? !!wallet : !!wallet && size <= 0n}>{step || (wallet ? `${selling ? 'Sell' : 'Buy'} ${coin.sign}` : m.fake ? 'Get fake money' : 'Connect wallet')}</Act>
      <p className="said" role="status" data-bad={said?.bad ? '1' : '0'}>{said?.text}</p><WalletLine />
      <details><summary>The details</summary><p>{quote ? `At least ${selling ? `${plain(Number(quote.minOut) / 1e9)} SOL` : amount(quote.minOut)}, or nothing happens. Pool fees: ${plain(+quote.feeSol)} SOL. This ${selling ? 'sell' : 'buy'} moves ${names}. ` : ''}{steps.length > 2 && `It goes ${(selling ? [...steps].reverse() : steps).join(' to ')}. `}{!selling && held === 0n && 'Your first buy of a coin also takes about 0.002 SOL to open an account for it. '}{twins > 0 && `Careful, ${twins + 1} coins here are called that. `}Address: <button type="button" className="link" title={`Copy ${coin.id}`} onClick={() => void navigator.clipboard?.writeText(coin.id).then(() => setCopied(true))}>{copied ? 'copied' : `${coin.id.slice(0, 4)}…${coin.id.slice(-4)}`}</button></p></details>
    </div>
  );
}
