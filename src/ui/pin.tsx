'use client';
import { useState } from 'react';
import { OFFICIAL } from '@/lib/names';
import './pin.css';

/** The one real $SNGL, always at the top of the Coins page, with its address. It trades at Raydium, not in a pool of ours. */
export function Pin() {
  const [copied, setCopied] = useState(false), copy = () => void navigator.clipboard.writeText(OFFICIAL).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => {});
  return (
    <section className="pin" aria-label="The official coin of Singularity">
      <img src="/art/mark.webp" alt="" width={64} height={64} />
      <div className="name"><p><b>$SNGL</b><span className="official">Official</span></p><p className="quiet">Singularity</p></div>
      <div className="ca"><code>{OFFICIAL}</code><button type="button" className="link" onClick={copy} aria-live="polite">{copied ? 'Copied' : 'Copy address'}</button></div>
      <a className="act" href={`https://raydium.io/launchpad/token/?mint=${OFFICIAL}`} target="_blank" rel="noreferrer">Buy on Raydium</a>
    </section>
  );
}
