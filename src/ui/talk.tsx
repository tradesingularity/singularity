'use client';
import { useEffect, useState } from 'react';
import { ago, ask, LIVE, type Coin } from '@/lib/market';
import { purse, useWallet } from '@/lib/wallet';
import { Act } from './act';
import './form.css';

type Line = { id: string; from: string; text: string; at: number; answer: { text: string; at: number } | null };
/** Holders write, the AI may answer. What they write is never an order. */
export function Talk({ coin }: { coin: Coin }) {
  const { wallet, coins } = useWallet(), holds = BigInt(coins[coin.id] ?? 0) > 0n, [lines, setLines] = useState<Line[] | null>(LIVE ? null : []), [said, setSaid] = useState<{ bad?: boolean; text: string } | null>(null), [busy, setBusy] = useState(false), load = () => ask<Line[]>(`/talk/${coin.id}`).then(setLines).catch(() => setLines((l) => l ?? []));
  useEffect(() => { if (!LIVE) return; void load(); const t = setInterval(load, 20_000); return () => clearInterval(t); }, [coin.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async (e: React.FormEvent<HTMLFormElement>) => { e.preventDefault(); const form = e.currentTarget, text = String(new FormData(form).get('text') ?? '').trim(); if (!text || !wallet) return; const at = Date.now(); setBusy(true); setSaid(null); try { await ask('/ask', { mint: coin.id, text, wallet: wallet.address, at, signature: await purse.say(`Singularity: a message for ${coin.id}\ntext: ${text}\nat: ${at}`) }); form.reset(); setSaid({ text: 'Sent. The AI reads it the next time it thinks.' }); await load(); } catch (x) { setSaid({ bad: true, text: (x as Error).message }); } finally { setBusy(false); } };
  return (
    <section className="talk-to"><h2>Talk to it</h2>
      {holds ? <form onSubmit={(e) => void send(e)}><label className="field"><span>Your message. It may answer, but it never takes orders about money.</span><input name="text" maxLength={200} autoComplete="off" /></label><div className="go"><Act type="submit" busy={busy}>Send</Act><p className="said" role="status" data-bad={said?.bad ? '1' : '0'}>{said?.text}</p></div></form> : <p>Everybody who holds {coin.sign} can write to its AI, and it answers in public.</p>}
      {lines && lines.length > 0 && <ol>{lines.slice(0, 12).map((l) => <li key={l.id}><p className="quiet" suppressHydrationWarning>{l.from.slice(0, 4)}…{l.from.slice(-4)}, {ago(l.at)}</p><p className="of-human">{l.text}</p>{l.answer ? <p className="of-ai">{l.answer.text}</p> : <p className="quiet">No answer yet</p>}</li>)}</ol>}
    </section>
  );
}
