/** What a coin was worth at a moment, in dollars. */
export type Point = { /** ms */ at: number; usd: number };
/** A chart never has more points than this, from the launch until now. */
export const MOST = 240;
const LEAST = 5000;

/**
 * One more look at the price. The newest point moves along until there is room for the next one, so the points stay evenly apart, and a young coin has them closer together than an old one.
 * While this server was off there are simply no points. true when a new one was made, and it is time to write the chart down.
 */
export function add(list: Point[], at: number, usd: number): boolean {
  const last = list.at(-1), before = list.at(-2); usd = Math.round(usd * 100) / 100; if (last && at <= last.at) { last.usd = usd; return false; }
  const room = Math.max(LEAST, (at - (list[0]?.at ?? at)) / MOST); if (last && before && last.at - before.at < room && at - last.at < room * 3) { last.at = at; last.usd = usd; return false; }
  list.push({ at, usd }); if (list.length <= MOST) return true;
  // the point whose neighbours are closest together is missed the least. The first and the last always stay
  let least = 1; for (let i = 1; i < list.length - 1; i++) if (list[i + 1].at - list[i - 1].at < list[least + 1].at - list[least - 1].at) least = i; list.splice(least, 1); return true;
}
