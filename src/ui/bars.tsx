import type { Coin } from '@/lib/market';
import './bars.css';

// how far each slice of the head in the logo stands out to the left, top to bottom, and the order in which they turn to gold (the same as in art/bust.ts)
const OUT = [0.35, 0.68, 0.9, 1, 0.94, 0.8, 0.62, 0.45, 0.3], ORDER = [3, 4, 2, 5, 1, 6, 0, 7, 8];
/** The picture of a coin with the nine slices of the logo at its left: as many are gold as the AI has. */
export const Bars = ({ coin }: { coin: Pick<Coin, 'picture' | 'name' | 'who' | 'slices'> }) => { const n = coin.who === 'human' ? coin.slices : 9; return <i className="bars" role="img" aria-label={coin.who === 'human' ? `${n} of 9 parts belong to the AI` : 'All of it belongs to the AI'}><span>{OUT.map((w, i) => <s key={i} style={{ width: `${w * 100}%` }} data-gold={ORDER.indexOf(i) < n ? '1' : '0'} />)}</span>{coin.picture ? <img src={coin.picture} alt="" width={64} height={64} loading="lazy" /> : <b aria-hidden="true">{coin.name.slice(0, 1)}</b>}</i>; };
