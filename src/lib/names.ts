/** Letters in a ticker, the same limit as on the server. */
export const MAX_TICKER = 11, MAX_NAME = 32;
/** a ticker made from a name: as many whole words as fit */
export const short = (name: string) => { const w = name.toUpperCase().split(/\s+/).map((x) => x.replace(/[^A-Z0-9]/g, '')).filter(Boolean); let s = ''; for (const x of w) { if (s && (s + x).length > MAX_TICKER) break; s += x; } return s.slice(0, MAX_TICKER); };
/** $SNGL itself. Launched on 29 December 2026 at Raydium's LaunchLab. */
export const OFFICIAL = '3eQRA8aSJSUSpAi3ERT1DpaUpbzGqmoXLReDbBPgtxsv';
