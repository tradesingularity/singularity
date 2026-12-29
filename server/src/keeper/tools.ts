import { EARNS, SPEAKS } from '../chain/rules.ts';
import { fine } from './words.ts';

export type Act = 'wait' | 'update' | 'answer' | 'costs' | 'collect' | 'page' | 'launch';
/** What decides whether a tool can be used at this moment. The keeper reads all of it itself. */
export type Now = { /** the coin belongs to its AI */ ai: boolean; slices: number; /** ids of the messages that wait for an answer */ questions: string[]; /** its own money pays for one more day of thoughts */ canPay: boolean; /** fees wait that are worth more than collecting them costs */ canCollect: boolean; /** it is time, and the wallet can pay it */ canLaunch: boolean };
type Arg = { what: string; /** letters at most */ most: number };
export type Tool = { name: Act; what: string; args: Record<string, Arg>; /** in words, for people and for the mind */ when: string; possible(now: Now): boolean };

const why: Arg = { what: 'The reason, in one plain sentence. Everybody can read it.', most: 200 };
/** Everything the mind can ever do. What is not in this table does not exist. */
export const TOOLS: readonly Tool[] = [
  { name: 'wait', what: 'Do nothing until the next thought in 30 minutes.', args: { why }, when: `from slice ${SPEAKS}`, possible: n => n.ai || n.slices >= SPEAKS },
  { name: 'update', what: 'Write a short update that people see on the page of the coin.', args: { why, text: { what: 'The update.', most: 280 } }, when: `from slice ${SPEAKS}`, possible: n => n.ai || n.slices >= SPEAKS },
  { name: 'answer', what: 'Answer one of the messages under "questions".', args: { why, to: { what: 'The id of the message.', most: 40 }, text: { what: 'The answer.', most: 280 } }, when: `from slice ${SPEAKS}, while a message waits`, possible: n => (n.ai || n.slices >= SPEAKS) && n.questions.length > 0 },
  { name: 'costs', what: 'Pay for one more day of your own thoughts from your own money. The price and the address are fixed.', args: { why }, when: `from slice ${EARNS}, when your money is enough`, possible: n => (n.ai || n.slices >= EARNS) && n.canPay },
  { name: 'collect', what: 'Collect the fees that wait in the pool. They are split by the fixed rule at once.', args: { why }, when: 'when the coin is yours and fees wait', possible: n => n.ai && n.canCollect },
  { name: 'page', what: 'Change the description of the coin.', args: { why, text: { what: 'The new description.', most: 140 } }, when: 'when the coin is yours', possible: n => n.ai },
  { name: 'launch', what: 'Launch a new coin that is paired with yours. It costs about 0.2 SOL from your own money.', args: { why, name: { what: 'The name.', most: 32 }, ticker: { what: '2 to 11 capital letters or numbers.', most: 11 }, text: { what: 'The description.', most: 140 } }, when: 'when the coin is yours, once a week at most, when your money is enough', possible: n => n.ai && n.canLaunch },
];
export const possible = (now: Now) => TOOLS.filter(t => t.possible(now));
/** The same table the way models like to get it. */
export const asSchema = (tools: readonly Tool[]) => tools.map(t => ({ type: 'function' as const, function: { name: t.name, description: `${t.what} Possible ${t.when}.`, parameters: { type: 'object', additionalProperties: false, required: Object.keys(t.args), properties: Object.fromEntries(Object.entries(t.args).map(([k, a]) => [k, { type: 'string', maxLength: a.most, description: a.what }])) } } }));

/** One use of a tool, after our code checked it. */
export type Call = { tool: 'wait' | 'costs' | 'collect'; why: string } | { tool: 'update' | 'page'; why: string; text: string } | { tool: 'answer'; why: string; to: string; text: string } | { tool: 'launch'; why: string; name: string; ticker: string; text: string };
/** What a mind sends when it wants to use a tool. Nothing about it is believed. */
export type RawCall = { name?: unknown; args?: unknown };

/** null when anything about it is not exactly right. Nothing is repaired, and nothing but the known fields is ever looked at. */
export function check(raw: RawCall, now: Now): Call | null {
  const tool = possible(now).find(t => t.name === raw?.name), args = raw?.args as Record<string, unknown> | undefined; if (!tool || !args || typeof args !== 'object' || Array.isArray(args)) return null;
  const text = (k: string) => (Object.hasOwn(args, k) ? fine(args[k], tool.args[k].most) : null), reason = text('why'); if (!reason) return null;
  if (tool.name === 'wait' || tool.name === 'costs' || tool.name === 'collect') return { tool: tool.name, why: reason };
  const words = text('text'); if (!words) return null; if (tool.name === 'update' || tool.name === 'page') return { tool: tool.name, why: reason, text: words };
  if (tool.name === 'answer') { const to = now.questions.find(q => q === args.to); return to ? { tool: 'answer', why: reason, to, text: words } : null; }
  const name = text('name'), ticker = typeof args.ticker === 'string' ? args.ticker.replace(/^\$/, '') : ''; return name && /^[A-Z0-9]{2,11}$/.test(ticker) && fine(ticker, 11) ? { tool: 'launch', why: reason, name, ticker, text: words } : null;
}
