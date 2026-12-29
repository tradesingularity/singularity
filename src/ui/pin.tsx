'use client';
import { useState } from 'react';
import { useMarket, usd } from '@/lib/market';
import { OFFICIAL } from '@/lib/names';
import './pin.css';

/** The one real $SNGL, always at the top of the Coins page, with its address. It trades at Raydium, not in a pool of ours. Its numbers come live from there. */
export function Pin() {
  const { official: o, solUsd } = useMarket(), r = o?.raised, [copied, setCopied] = useState(false), copy = () => void navigator.clipboard.writeText(OFFICIAL).then(() => { setCopied(true); setTimeout(() => setCopied(false), 2000); }, () => {});
  return (
    <section className="pin" aria-label="The official coin of Singularity">
      <img src="/art/mark.webp" alt="" width={64} height={64} />
      <div className="name"><p><b>$SNGL</b><span className="official">Official</span></p><p className="quiet">Singularity</p></div>
      <div className="ca"><code>{OFFICIAL}</code><button type="button" className="link" onClick={copy} aria-live="polite">{copied ? 'Copied' : 'Copy address'}</button></div>
      <a className="act" href={o && !r ? `https://raydium.io/swap/?inputMint=sol&outputMint=${OFFICIAL}` : `https://raydium.io/launchpad/token/?mint=${OFFICIAL}`} target="_blank" rel="noreferrer">Buy on Raydium</a>
      {o && solUsd > 0 && <dl className="live">
        <div><dt>Market cap</dt><dd>{usd(o.cap * solUsd)}</dd></div>
        {r && r.of > 0 && <div className="way"><dt>Until it gets its own pool</dt><dd>{r.sol.toFixed(1)} of {r.of.toFixed(0)} SOL</dd><i style={{ transform: `scaleX(${Math.min(1, r.sol / r.of)})` }} /></div>}
      </dl>}
    </section>
  );
}
