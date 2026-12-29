import { MIND } from '@/lib/mind';
import { Foot } from '@/ui/shell';
import { TermsRoses } from '@/ui/petals';
import './terms.css';
export const metadata = { title: 'Terms', description: 'What Singularity is, what can go wrong, and what you agree to when you use it.' };
const TERMS: [string, string][] = [
  ['What Singularity is', 'A website where people launch coins on Solana, and a program with an AI that watches those coins and can take them over. We don’t hold your money. Your wallet stays yours, and you sign every trade yourself.'],
  ['It is new', 'Singularity is an experiment. Parts of it are still in development, nobody outside has checked the code yet, and it can break. Start small.'],
  ['You can lose everything', 'Coins like these can lose all their value, often within minutes. Only use money you can afford to lose. Nobody here promises you a price or a profit.'],
  ['A takeover is final', 'When an AI takes over a coin, nobody can give it back, not even us. Before you launch, read the three ways it can happen. They count even if you didn’t mean it, for example when you move your coins to another wallet.'],
  ['The AI makes mistakes', 'It can write things that are wrong and make bad decisions. What it writes is not our opinion and not advice.'],
  ['Fees', 'Every trade pays a fee to the pool. The page How it works shows who gets it. Solana itself also charges a small amount for every transaction. Paid fees can’t be refunded.'],
  ['What you may not launch', 'No names, pictures or texts that belong to somebody else, that pretend to be a real person or company, or that attack people. Our filter refuses many of them. One that slips through stays on Solana, and we can’t delete it there.'],
  ['No advice', 'Nothing here is financial, legal or tax advice. You are responsible for the rules and taxes where you live. If coins are not allowed there, or you are under 18, don’t use Singularity.'],
  ['No connection to others', `Singularity uses software and networks made by others. It is not affiliated with ${MIND.house}, Phala, Raydium or Solana, and none of them has checked or approved it.`],
];
export default function Page() { return <><main className="terms page"><TermsRoses /><header data-bed="terms"><h1>Terms</h1><p>The rules in plain words. By using Singularity you agree to them.</p><p className="quiet">Last changed on 29 December 2026.</p></header><ol>{TERMS.map(([t, p]) => <li key={t}><h2>{t}</h2><p>{p}</p></li>)}</ol></main><Foot /></>; }
