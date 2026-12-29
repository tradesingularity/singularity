import type { Facts } from './mind.ts';
import type { Call } from './tools.ts';

/** A model can be wrong about its own coin. What people read has to fit the facts of this moment, or it is thrown away: every number, and who is in charge. */
export type Truth = { /** numbers that may stand with this unit. `any` is for numbers without one */ numbers: Record<'usd' | 'percent' | 'sol' | 'holders' | 'trades' | 'coins' | 'any', number[]>; /** a sentence like this is false right now (source of a regular expression, without upper and lower case) */ never: string; /** names with a number in them */ names: string[]; /** the market cap right now, in dollars */ cap: number | null; /** who gets how much of the fees */ split: { human: number; ai: number; singularity: number } };
const NUMBER = /(\$\s?)?(?<![\p{L}\d.,])(\d[\d,]*(?:\.\d+)?)\s?(k|m|b|thousand|million|billion)?\b\s?(%|percent\b|sol\b|holders?\b|trades?\b|\$?[\p{L}]+)?/giu, TIMES: Record<string, number> = { k: 1e3, thousand: 1e3, m: 1e6, million: 1e6, b: 1e9, billion: 1e9 };
/** "above $20,000" and "below $20,000", and the words that turn it around or make it a condition */
export const OVER = String.raw`\b(above|over|past|beyond|exceed(?:s|ed|ing)?|reached|hit|crossed|passed|at least|more than)\s+(?:the\s+|a\s+)?\$\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m|thousand|million)?`, UNDER = String.raw`\b(below|under|beneath|less than|short of)\s+(?:the\s+|a\s+)?\$\s?(\d[\d,]*(?:\.\d+)?)\s?(k|m|thousand|million)?`;
/** "the market cap is $50,000": then it has to be the market cap, and not the point of the takeover */
export const WORTH = String.raw`\b(market cap|worth|valued)\b`, GOAL = String.raw`\b(take ?overs?|takes? over|took over|in charge|in control|goal|threshold|trigger|target|point|mark|condition|graduat\w*|ascension)\b`;
/** numbers in words can't be compared, so they have to be written with digits. "ten minutes" and "one coin" are fine */
export const SPELLED = String.raw`\b(eleven|twelve|thirteen|fourteen|fifteen|sixteen|seventeen|eighteen|nineteen|twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety|(?<!\d)(?<!\d )(hundred|thousand|million|billion)s?|dozens?)\b|\b(zero|one|two|three|four|five|six|seven|eight|nine|ten) (holders?|trades?|sol|percent|dollars?|usd)\b`;
export const UNLESS = String.raw`\b(not|never|no|if|when|once|until|unless|only|would|must|needs?|has to|have to|stays?|without|before|yet|or)\b|n't`;
const HE = '(?:human|creator|launcher|founder|dev|developer)', /** up to three words between, but none that turns it around */ NOW = '(?: (?!no |not |never |longer )\\w+){0,3}?';
/** "the human gets 80%" */
export const GETS = String.raw`\b(human|creator|launcher|founder|ai|i|singularity|sngl)(?: (?:still|now|also|only|always))* (?:gets?|got|receives?|earns?|keeps?|takes?|has|have|collects?)(?: (?:still|now|also|only|about))* (\d+(?:\.\d+)?)\s?(?:%|percent)`;
/** "80% to the human" */
export const SHARE = String.raw`(\d+(?:\.\d+)?)\s?(?:%|percent)(?: of (?:the |all )?(?:trading )?fees)?(?: goes| go| is| are| stays?)?(?: to| for| with) (?:the |its |a |my )?(human|creator|launcher|founder|ai|me|myself|singularity|sngl)\b`;
const I = "(i|i'm|i am|we|the ai|this ai|its ai|an ai|ai|hermes)";
/** Things only a coin of its AI may say, and things only a coin of a human may say. */
const OF_AI = `\\b(took|has taken|have taken|had taken|been taken|was taken|were taken|taken) (it )?(over|control)|takeover( is| was| has| now| already)* (active|live|complete|completed|done|over|happened|begun|started|in effect)|\\b(?<!if )(?<!whether )${I}( am| is|'m)?( now| already| currently)* (in charge|in control|in full control|running (this|the|it)|run (this|the|it)|runs (this|the|it)|control(s)? (this|the|it)|own(s)? (this|the|it)|rule(s)?\\b)|human control (has )?(is )?(now )?(ended|over|gone)|no human (is|runs|controls|can)|(ascension|betrayal|silence)( has| is| was)* (complete|completed|done|happened|reached)|\\bby (ascension|betrayal|silence)\\b|belongs?( now)? to (its|the|an|this) ai|\\b${I}( now| already| fully)* (has|have|got|holds?|with|gained?|took) (now )?(the |all |full |complete |sole |total |its )*(control|keys?|power)|${HE} (can|may) ?(no longer|not|never|n't)|${HE} (has |have )?(lost|no longer (has|have|holds?|controls?|decides?|runs?|rules?))|no ${HE} (left|anymore|any more)|\\bwithout (a |its |the |any )?${HE}\\b`;
const OF_HUMAN = `\\b(?<!no )(human|creator|launcher|founder|dev|developer)('s)?( is| was)?( still| now| currently)* (in charge|in control|run(s|ning)? (this|the|it)|control(s|ling)? (this|the|it))\\b|\\b(?<!no )${HE}('s)?${NOW} (in charge|in control)\\b|\\b(?<!no )${HE}( still| now| currently| always)* (decides?|rules?|controls?|(holds?|has|have|keeps?|owns?) (the |all |full |its )*(keys?|control|power))\\b|belongs?( still| now)? to (its|the|a) ${HE}\\b`;

export function truth(f: Facts): Truth {
  const fees = [f.fees.human, f.fees.ai, f.fees.singularity], wait = f.wallet.waitingFeesSol, usd = [f.averageUsd, f.takeoverUsd].filter((x): x is number => x !== null && x > 0), sol = [f.wallet.sol, wait, ...fees.map(x => (wait * x) / 100)], own = f.incharge === 'you';
  const said = f.lastLines.flatMap(l => [...l.text.matchAll(NUMBER)]), past = said.map(value); sol.push(...said.filter(m => /^sol$/i.test(m[4] ?? '')).map(value));
  return { cap: f.averageUsd, split: f.fees, never: `${own ? OF_HUMAN : OF_AI}|\\$?\\b(${[f.coin.ticker, f.quoted.name].filter(n => n && !/^(singularity|sngl)$/i.test(n)).map(n => n.replace(/[\\^$.*+?()[\]{}|/]/g, '\\$&')).join('|') || '(?!x)x'})\\b (now |also |still )?(gets?|takes?|keeps?|receives?|earns?) \\d`, names: [f.coin.ticker, f.coin.paired, f.quoted.name], numbers: { usd, percent: fees, sol, holders: [f.day.holders], trades: [f.day.trades], coins: [f.wallet.parentCoins], any: [...usd, ...fees, ...sol, f.day.holders, f.day.trades, f.wallet.parentCoins, f.slices, 9, 10, f.thoughtsLeft, f.hoursSinceTakeover ?? 0, ...f.lastLines.map(l => l.hoursAgo), ...past, 1, 2, 3, 24, 100] } };
}
const value = (m: RegExpMatchArray) => Number(m[2].replace(/,/g, '')) * (TIMES[(m[3] ?? '').toLowerCase()] ?? 1);
/** as exact as it is written: 38.7K fits 38,650, and "about 40,000" fits it too, 45,000 doesn't */
const fits = (said: number, written: string, times: number, is: number) => { const after = written.split('.')[1]?.length ?? 0; return Math.abs(said - is) <= Math.max(0.51 * times * 10 ** -after, Math.abs(is) * 0.04); };

/** What is false about a text, or null. The words go back to the model, so it can say it right. */
export function wrong(text: string, t: Truth): string | null {
  if (new RegExp(SPELLED, 'iu').test(text)) return 'Write every number with digits, exactly as it stands in the facts.';
  let flat = text.replace(/[’‘`´]/g, "'"); if (new RegExp(t.never, 'iu').test(flat)) return t.never === OF_AI ? 'The human is in charge of this coin right now. Don’t say or suggest that the AI is.' : 'The AI is in charge of this coin right now, not a human.';
  // a comparison with the market cap has to be the right way around
  const unless = new RegExp(UNLESS, 'iu');
  if (t.cap) for (const s of flat.split(/(?<=[a-z0-9)%])[.!?;]\s|\n/i)) {
    if (new RegExp(WORTH, 'iu').test(s) && !new RegExp(GOAL, 'iu').test(s)) for (const m of s.matchAll(NUMBER)) if (m[1] && !unless.test(s.slice(0, m.index)) && !fits(value(m), m[2].replace(/,/g, ''), TIMES[(m[3] ?? '').toLowerCase()] ?? 1, t.cap) && !new RegExp(`(${OVER}|${UNDER})`, 'iu').test(s)) return `The market cap is $${Math.round(t.cap).toLocaleString('en-US')}, not ${m[0].trim()}.`;
    // only words before it can turn it around: "passed $50,000, with no human left" still says that it passed
    for (const [rule, over] of [[OVER, true], [UNDER, false]] as const) for (const m of s.matchAll(new RegExp(rule, 'giu'))) if (!unless.test(s.slice(0, m.index))) {
    const n = Number(m[2].replace(/,/g, '')) * (TIMES[(m[3] ?? '').toLowerCase()] ?? 1); if (over ? t.cap < n * 0.98 : t.cap > n * 1.02) return `The market cap is ${over ? 'below' : 'above'} $${n.toLocaleString('en-US')}, not ${over ? 'above' : 'below'} it.`; }
  }
  for (const [n, name] of [...[...flat.matchAll(new RegExp(SHARE, 'giu'))].map(m => [m[1], m[2]]), ...[...flat.matchAll(new RegExp(GETS, 'giu'))].map(m => [m[2], m[1]])]) { const to = name.toLowerCase(), who = /^(singularity|sngl)$/.test(to) ? 'singularity' : /^(ai|i|me|myself)$/.test(to) ? 'ai' : 'human'; if (Number(n) !== t.split[who]) return `The fees are split like this: human ${t.split.human}%, AI ${t.split.ai}%, Singularity ${t.split.singularity}%.`; }
  for (const n of [...t.names].sort((a, b) => b.length - a.length)) if (n && /\d/.test(n)) flat = flat.replaceAll(n, ' ');
  for (const m of flat.matchAll(NUMBER)) {
    const unit = (m[4] ?? '').toLowerCase(), kind = m[1] ? 'usd' : /^(%|percent)$/.test(unit) ? 'percent' : unit === 'sol' ? 'sol' : unit.startsWith('holder') ? 'holders' : unit.startsWith('trade') ? 'trades' : unit.startsWith('$') || t.names[1]?.toLowerCase() === unit ? 'coins' : 'any';
    if (!t.numbers[kind].some(x => fits(value(m), m[2].replace(/,/g, ''), TIMES[(m[3] ?? '').toLowerCase()] ?? 1, x))) return `${m[0].trim()} is not in the facts.`;
  }
  return null;
}
/** Only the calls that say nothing false. */
export const honest = (calls: Call[], f: Facts) => { const t = truth(f); return calls.filter(c => !wrong(c.why, t) && !('text' in c && c.tool !== 'launch' && wrong(c.text, t))); };
