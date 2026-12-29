'use client';
import { useEffect, useRef, useState } from 'react';
import { useMarket } from '@/lib/market';
import { purse, useWallet, type Standard } from '@/lib/wallet';
import { Act } from './act';
import './purse.css';

export const brief = (a: string) => `${a.slice(0, 4)}…${a.slice(-4)}`;
const sol = (n: number) => (n < 0.01 && n > 0 ? 'less than 0.01' : n.toFixed(2));

/** One quiet line that says which wallet is in use. It opens the window. */
export function WalletLine() {
  const m = useMarket(), { wallet, sol: has } = useWallet(); if (m.state !== 'ready' || !wallet) return null;
  return <button type="button" className="wallet-line" onClick={() => purse.show()}><span>{wallet.name}</span><span className="num">{sol(has)} {m.fake ? 'fake SOL' : 'SOL'}</span></button>;
}

/** The one window for the wallet: pick one, wait for it, see it, and what to do when something is missing. */
export function Purse() {
  const m = useMarket(), { wallet, sol: has, busy } = useWallet(), box = useRef<HTMLDialogElement>(null), [need, setNeed] = useState(0), [wait, setWait] = useState<Standard | null>(null), [said, setSaid] = useState(''), [copied, setCopied] = useState(false), round = useRef(0);
  useEffect(() => { if (m.state !== 'ready') return; if (m.fake) void purse.back(); else purse.look(); }, [m.state, m.fake]);
  useEffect(() => { const f = (e: Event) => { setNeed((e as CustomEvent<number>).detail || 0); setSaid(''); setCopied(false); if (!box.current?.open) box.current?.showModal(); }; addEventListener('purse', f); return () => removeEventListener('purse', f); }, []);
  const close = () => { round.current++; setWait(null); box.current?.close(); };
  const connect = async (w: Standard) => { const mine = ++round.current; setSaid(''); setWait(w); try { await purse.connect(w); if (mine === round.current) { setWait(null); if (!need) box.current?.close(); } } catch (x) { if (mine === round.current) { setWait(null); setSaid((x as Error).message); } } };
  const more = () => { setSaid(''); (wallet ? purse.more() : purse.practice()).catch((x: Error) => setSaid(x.message)); }, short = !!wallet && need > 0 && has < need, unit = m.fake ? 'fake SOL' : 'SOL';
  return (
    <dialog className="purse" ref={box} aria-labelledby="purse-title" onClose={() => { round.current++; setWait(null); }} onClick={(e) => { if (e.target === box.current) close(); }}>
      <div className="inside">
        <button type="button" className="shut" aria-label="Close" onClick={close}><svg viewBox="0 0 20 20" width="20" height="20" aria-hidden="true"><path d="M3 3l14 14M17 3L3 17" stroke="currentColor" strokeWidth="1.5" /></svg></button>
        {wait ? <><h2 id="purse-title">Waiting for {wait.name}</h2><p>Say yes in the window of your wallet. If you don’t see it, look for its icon at the top of your browser.</p><div className="waits" /><button type="button" className="link" onClick={() => { round.current++; setWait(null); }}>Pick another wallet</button></>
          : wallet ? <><h2 id="purse-title">{short ? 'Not enough SOL' : wallet.name}</h2>
            {short && <p>You need about {need.toFixed(2)} {unit}. This wallet has {sol(has)}. {m.fake ? '' : 'Send SOL to the address below, then try again.'}</p>}
            <dl><div><dt>Address</dt><dd title={wallet.address}>{brief(wallet.address)}</dd></div><div><dt>In it</dt><dd className="num">{sol(has)} {unit}</dd></div></dl>
            {m.fake && <Act wide busy={busy} onClick={more}>Get 10 fake SOL</Act>}<div className="row"><button type="button" className="link" onClick={() => void navigator.clipboard.writeText(wallet.address).then(() => setCopied(true), () => setSaid('The address couldn’t be copied.'))}>{copied ? 'Copied' : 'Copy address'}</button>{!m.fake && <button type="button" className="link" onClick={() => { purse.leave(); close(); }}>Disconnect</button>}</div></>
          : m.fake ? <><h2 id="purse-title">Your test wallet</h2><p>This is our test market. You get a wallet with fake money, made in this browser.</p><Act wide busy={busy} onClick={more}>Get fake money</Act></>
          : purse.found.length ? <><h2 id="purse-title">Pick your wallet</h2><ul>{purse.found.map((w) => <li key={w.name}><button type="button" onClick={() => void connect(w)}><img src={w.icon} alt="" width={32} height={32} />{w.name}</button></li>)}</ul></>
          : <><h2 id="purse-title">No wallet found</h2><p>You need a Solana wallet to launch or buy. Install one, for example <a href="https://phantom.com" target="_blank" rel="noreferrer">Phantom</a> or <a href="https://solflare.com" target="_blank" rel="noreferrer">Solflare</a>, then load this page again.</p><p>On a phone, open this page in the browser inside your wallet app.</p><Act wide onClick={() => location.reload()}>Load the page again</Act></>}
        {said && <p className="bad" role="alert">{said}</p>}
      </div>
    </dialog>
  );
}
