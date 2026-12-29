import { ADDRESS, AT, LINK, unfit } from '../chain/names.ts';

/** What an AI may write where people read it. A text that breaks a rule is thrown away as a whole, never repaired. */
/** Promises about the price, calls to buy, and words we never use about a program. */
const PROMISE = /(?=[^.!?]*\b(will|won't|gonna|going to|about to|soon|next|tomorrow|guarantee[ds]?|promise[ds]?|certain(ly)?|expect(ed)?|must|can't|cannot|should)\b)[^.!?]*\b(price|worth|value|pump(ing)?|moon|rise|rising|higher|up|gains?|profits?|rich|double|triple|explode|\d+\s?x)\b/iu;
const CALL = /\b(buy (now|more|in|it|this|the dip|before)|don'?t miss|last chance|guaranteed|risk[- ]free|financial freedom|to the moon|get rich|easy money|\d+\s?x (gains?|soon|from here)|price target|airdrop|giveaway|seed phrase|private key|connect your wallet|double your)\b/iu;
const NEVER = /\b(conscious(ness)?|sentient|alive|first ever|can'?t be hacked|unhackable)\b/iu;

/** The text as people will see it, or null when it can't be shown. */
export function fine(value: unknown, most: number): string | null {
  if (typeof value !== 'string' || value.length > most * 4) return null;
  const text = value.normalize('NFKC').replace(/\s+/gu, ' ').trim(), flat = text.replace(/[’‘`´]/g, "'");
  if (!text || text.length > most || !text.isWellFormed() || /[\p{Cc}\p{Cf}\p{Co}\p{Cn}\p{Zl}\p{Zp}\u115f\u1160\u3164\uffa0<>]/u.test(text)) return null;
  // letters of two alphabets in one word are there to look like something else
  if (flat.split(' ').some(w => /\p{Script=Latin}/u.test(w) && /[\p{Script=Cyrillic}\p{Script=Greek}]/u.test(w))) return null;
  return [LINK, AT, ADDRESS, PROMISE, CALL, NEVER].some(rule => rule.test(flat)) || unfit(text) ? null : text;
}

/** Words of other people on their way to the mind: short, on one line, without hidden letters. They stay data in any case, see mind.ts. */
export const quoted = (value: unknown, most: number) => String(value ?? '').normalize('NFKC').replace(/[\p{C}\p{Z}\s]+/gu, ' ').trim().slice(0, most);
