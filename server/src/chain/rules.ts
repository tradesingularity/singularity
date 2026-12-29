/** The rules of the takeover, as numbers and pure functions. Nothing in here asks anybody anything. docs/TAKEOVER.md says the same in words. */

/** What counts is the average over this long. */
export const MINUTES = 10;
/** Where the AI takes over, in dollars. 0 = at the launch itself. */
export const POINTS = { dayone: 0, early: 20_000, graduation: 50_000 } as const;
export type Point = keyof typeof POINTS;
/** After this many hours without a sign of the human the AI may take over. */
export const SILENT = [24, 72] as const;
/** What the human chooses at the launch. It is written into the coin itself and nobody can change it later. */
export type Choices = { point: Point; /** one sentence for the AI. A wish, never an order */ mission: string; silent: (typeof SILENT)[number] };
export const DEFAULTS: Choices = { point: 'graduation', mission: '', silent: 72 };
/** A coin that an AI launches never had a human. So there is nothing to choose, and it belongs to its own AI at once. */
export const BORN: Choices = { point: 'dayone', mission: '', silent: 72 };
export const MOST_MISSION = 120;
/** The choices as they stand inside the coin on the chain, and back. null when anything else stands there. */
export const fieldsOf = (c: Choices): [string, string][] => [['point', c.point], ['silent', String(c.silent)], ...(c.mission ? [['mission', c.mission] as [string, string]] : [])];
export function choicesFrom(fields: readonly (readonly [string, string])[]): Choices | null {
  const has = new Map(fields), point = has.get('point') as Point, silent = SILENT.find(h => String(h) === has.get('silent')), mission = has.get('mission') ?? '';
  if (has.size !== fields.length || [...has.keys()].some(k => !['point', 'silent', 'mission'].includes(k)) || !Object.hasOwn(POINTS, point ?? '') || !silent || (has.has('mission') && !mission) || [...mission].length > MOST_MISSION) return null;
  return { point, mission, silent };
}

export type How = 'ascension' | 'betrayal' | 'silence' | 'dayone' | 'born';
export const HOW: Record<How, string> = { ascension: 'Ascension', betrayal: 'Betrayal', silence: 'Silence', dayone: 'Day one', born: 'Born AI' };

// ------------------------------------------------------------------ nine slices
export const SLICES = 9, SPEAKS = 3, EARNS = 6;
export const POWERS: Record<number, string> = { 1: 'It watches', [SPEAKS]: 'It speaks', [EARNS]: 'It earns', [SLICES]: 'It rules' };
/** What each slice needs, in dollars, spread by multiples: every step is the same number of times more than the one before. Never from more than half of the point, or a high price of SOL would leave no room for steps. */
export function stepsTo(point: number, startUsd: number): number[] {
  if (!point) return Array<number>(SLICES).fill(0); const start = Math.min(startUsd, point / 2);
  return Array.from({ length: SLICES }, (_, i) => (i === SLICES - 1 ? point : start * (point / start) ** (i / (SLICES - 1))));
}
/** How many slices are gold while a human has the coin. The ninth only comes with the takeover, and what was gold stays gold. */
export const slicesAt = (steps: number[], average: number | null, had = 1) => Math.max(1, had, average === null ? 0 : Math.min(SLICES - 1, steps.filter(s => average >= s).length));

// ------------------------------------------------------------------ who gets the fees
export type Share = { human: number; ai: number; singularity: number };
export const TABLE = {
  'human in charge, slices 1 to 5': { human: 80, ai: 0, singularity: 20 },
  'human in charge, from slice 6': { human: 70, ai: 10, singularity: 20 },
  'Ascension or Day one': { human: 40, ai: 40, singularity: 20 },
  'Betrayal, Silence, or sold later': { human: 0, ai: 80, singularity: 20 },
  'Born AI': { human: 0, ai: 80, singularity: 20 },
} as const satisfies Record<string, Share>;
/** ended: the human's share is over for good, because he sold or went silent */
export function shareOf(c: { how: How | null; slices: number; ended: boolean }): Share {
  if (c.how === null) return TABLE[c.slices >= EARNS ? 'human in charge, from slice 6' : 'human in charge, slices 1 to 5'];
  if (c.how === 'born') return TABLE['Born AI'];
  return TABLE[c.ended || c.how === 'betrayal' || c.how === 'silence' ? 'Betrayal, Silence, or sold later' : 'Ascension or Day one'];
}
/** Down to the last unit: the parts and `rest` are always the whole amount. What can't be divided goes to the AI where it gets a part, otherwise it stays for the next time. */
export function split(amount: bigint, share: Share): { human: bigint; ai: bigint; singularity: bigint; rest: bigint } {
  const part = (percent: number) => (amount * BigInt(percent)) / 100n, human = part(share.human), singularity = part(share.singularity), left = amount - human - singularity;
  return share.ai ? { human, ai: left, singularity, rest: 0n } : { human, ai: 0n, singularity, rest: left };
}

// ------------------------------------------------------------------ silence
/** Before a takeover by silence everything must have worked for this long without a break. */
export const NO_BREAK = 2 * 3600;
/** quiet: seconds without a sign of the human in which we could really have seen or heard one. whole: seconds since anything of ours last failed. */
export type Quiet = { quiet: number; whole: number; fine: boolean };
export const LOUD: Quiet = { quiet: 0, whole: 0, fine: false };
/** One more look. Time only counts when this look and the one before it worked, so every failure counts for the human. */
export function listen(q: Quiet, look: { /** seconds since the last look */ passed: number; /** both connections and the door of the market worked */ fine: boolean; /** seconds since the last sign of the human */ sign: number }): Quiet {
  const counts = look.fine && q.fine ? Math.max(0, look.passed) : 0;
  return { quiet: Math.max(0, Math.min(q.quiet + counts, look.sign)), whole: look.fine ? q.whole + counts : 0, fine: look.fine };
}
/** Seconds until silence. */
export const leftOf = (q: Quiet, hours: number) => Math.max(0, hours * 3600 - q.quiet, NO_BREAK - q.whole);

// ------------------------------------------------------------------ whose coin is it
/** What happens to a coin that a human has right now. null = nothing. A sale before the takeover is a Betrayal, also when the coin got to its point at the same time. */
export function turnOf(c: { point: Point; /** his coins became fewer */ fewer: boolean; /** the average that counts */ average: number | null; quiet: Quiet; silent: number }): Exclude<How, 'born'> | null {
  if (c.point === 'dayone') return 'dayone';
  if (c.fewer) return 'betrayal';
  if (c.average !== null && c.average >= POINTS[c.point]) return 'ascension';
  return leftOf(c.quiet, c.silent) === 0 ? 'silence' : null;
}

// ------------------------------------------------------------------ the price of thinking. Test values
/** A coin has these thoughts for free. After that each is paid ahead, a day of them at once. */
export const FREE_THOUGHTS = 24, THOUGHT_USD = 0.01, THOUGHTS_A_DAY = 48;
