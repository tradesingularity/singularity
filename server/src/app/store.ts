import { DatabaseSync } from 'node:sqlite';
import type { Entry, Question, Sign } from '../chain/entry.ts';
import { SLICES } from '../chain/rules.ts';
import type { Choices, How } from '../chain/rules.ts';
import type { CoinRef, Side, Trade } from '../chain/types.ts';
import type { Point } from './chart.ts';

/** What people see of a coin. */
export type Card = { /** the file with its public description */ meta: string; name: string; ticker: string; picture: string; about: string; x: string; site: string; /** what its human chose at the launch. null for the center */ chosen: Choices | null };
/** The moment a coin went to its AI. */
export type Crossed = { how: How; at: number; signature: string; usd: number };
export type Coin = Card & { ref: CoinRef; mint: string; parent: string | null; launcher: string; at: number; /** null while a human is in charge */ crossed: Crossed | null; /** the human's share has ended */ sold: boolean; /** gold slices. What is gold stays gold */ slices: number; /** the last update its AI wrote */ words: string };
/** A message of a holder, and what the AI said to it. */
export type Line = { id: string; from: string; text: string; at: number; answer: { text: string; at: number } | null };
export type Made = { transactions: string[]; keys: string[]; costSol: string; firstBuyOut: string };
export type Prepared = { card: Card; ref: CoinRef; launcher: string; first: string; last: number; made: Made; /** 0 = only prepared, 1 = signed and passed on, 2 = the coin is on the chain */ sent: number; /** who has it gets this very plan again */ ticket: string };
export type TradeRow = { signature: string; coin: string; trader: string; side: Side; sol: string; tokens: string; at: number };

/** Everything the server remembers. The chain is the truth: this file only makes it quick to read. */
export class Store {
  readonly db: DatabaseSync;
  readonly coins = new Map<string, Coin>();

  constructor(file: string) {
    this.db = new DatabaseSync(file);
    this.db.exec(`PRAGMA journal_mode = WAL;
      CREATE TABLE IF NOT EXISTS coins (mint TEXT PRIMARY KEY, card TEXT NOT NULL, ref TEXT NOT NULL, launcher TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS launches (mint TEXT NOT NULL, position TEXT NOT NULL, card TEXT NOT NULL, ref TEXT NOT NULL, launcher TEXT NOT NULL, first TEXT NOT NULL, last INTEGER NOT NULL, made TEXT NOT NULL, sent INTEGER NOT NULL, at INTEGER NOT NULL, ticket TEXT NOT NULL, PRIMARY KEY (mint, position));
      CREATE TABLE IF NOT EXISTS trades (signature TEXT PRIMARY KEY, coin TEXT NOT NULL, trader TEXT NOT NULL, side TEXT NOT NULL, sol TEXT NOT NULL, tokens TEXT NOT NULL, touched TEXT NOT NULL, at INTEGER NOT NULL);
      CREATE INDEX IF NOT EXISTS trades_at ON trades (at);
      CREATE INDEX IF NOT EXISTS trades_coin ON trades (coin, at);
      CREATE TABLE IF NOT EXISTS holders (coin TEXT NOT NULL, owner TEXT NOT NULL, amount TEXT NOT NULL, slot INTEGER NOT NULL, PRIMARY KEY (coin, owner));
      CREATE INDEX IF NOT EXISTS holders_owner ON holders (owner);
      CREATE TABLE IF NOT EXISTS crossed (mint TEXT PRIMARY KEY, at INTEGER NOT NULL, signature TEXT NOT NULL, usd REAL NOT NULL, how TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sold (mint TEXT PRIMARY KEY, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS signs (wallet TEXT PRIMARY KEY, at INTEGER NOT NULL, signature TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS talk (id TEXT PRIMARY KEY, coin TEXT NOT NULL, wallet TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL, signature TEXT NOT NULL, came INTEGER NOT NULL, answer TEXT, answered INTEGER);
      CREATE INDEX IF NOT EXISTS talk_coin ON talk (coin, came);
      CREATE TABLE IF NOT EXISTS chart (mint TEXT PRIMARY KEY, points TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS entries (id TEXT PRIMARY KEY, coin TEXT NOT NULL, at INTEGER NOT NULL, kind TEXT NOT NULL, entry TEXT NOT NULL);
      CREATE INDEX IF NOT EXISTS entries_coin ON entries (coin, at);
      CREATE INDEX IF NOT EXISTS entries_at ON entries (at);
      CREATE TABLE IF NOT EXISTS edits (mint TEXT PRIMARY KEY, at INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS seen (pool TEXT PRIMARY KEY, signature TEXT NOT NULL);`);
    for (const row of this.db.prepare('SELECT * FROM coins ORDER BY at, rowid').all()) this.remember(row);
    for (const row of this.db.prepare('SELECT * FROM crossed').all()) { const coin = this.coins.get(row.mint as string); if (coin) { coin.crossed = { how: row.how as How, at: row.at as number, signature: row.signature as string, usd: row.usd as number }; coin.slices = SLICES; } }
    for (const row of this.db.prepare('SELECT mint FROM sold').all()) { const coin = this.coins.get(row.mint as string); if (coin) coin.sold = true; }
    for (const row of this.db.prepare("SELECT id, coin FROM entries WHERE kind = 'step'").all()) this.gold(row.coin as string, Number(String(row.id).slice(-1)));
    for (const coin of this.coins.values()) coin.words = this.lastWords(coin.mint);
  }
  private remember(row: Record<string, unknown>) {
    const ref = JSON.parse(row.ref as string) as CoinRef, coin: Coin = { ...(JSON.parse(row.card as string) as Card), ref, mint: ref.mint, parent: ref.parent, launcher: row.launcher as string, at: row.at as number, crossed: null, sold: false, slices: ref.parent ? 1 : 0, words: '' };
    this.coins.set(coin.mint, coin); return coin;
  }

  /** From the center out to this coin. */
  route(mint: string): Coin[] { const way: Coin[] = []; for (let at = this.coins.get(mint); at; at = at.parent ? this.coins.get(at.parent) : undefined) way.unshift(at); return way; }
  center() { return [...this.coins.values()].find(coin => coin.parent === null); }
  refs() { return [...this.coins.values()].map(coin => coin.ref); }

  /** A launch that was prepared. It is only listed once its pool is open. Trying again makes a new pool plan (ref), and any of them can be the one that arrives. */
  prepare(o: Prepared) { this.db.prepare('INSERT INTO launches VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(o.ref.mint, o.ref.position, JSON.stringify(o.card), JSON.stringify(o.ref), o.launcher, o.first, o.last, JSON.stringify(o.made), o.sent, Date.now(), o.ticket); }
  private plan(row: Record<string, unknown>): Prepared { return { card: JSON.parse(row.card as string), ref: JSON.parse(row.ref as string), launcher: row.launcher as string, first: row.first as string, last: row.last as number, made: JSON.parse(row.made as string), sent: row.sent as number, ticket: row.ticket as string }; }
  /** all plans of one coin, the newest first */
  prepared(mint: string) { return this.db.prepare('SELECT * FROM launches WHERE mint = ? ORDER BY at DESC, rowid DESC').all(mint).map(row => this.plan(row)); }
  /** Somebody signed it and we passed it on: from now on we look for it. */
  sent(mint: string, position: string) { this.db.prepare('UPDATE launches SET sent = 1 WHERE mint = ? AND position = ? AND sent = 0').run(mint, position); }
  /** The coin itself is on the chain. Only from now on its launcher sees it as unfinished: earlier, its address is still a secret. */
  made(mint: string) { this.db.prepare('UPDATE launches SET sent = 2 WHERE mint = ? AND sent = 1').run(mint); }
  /** Passed on, but we never heard whether the coin was made. */
  unsure() { return this.db.prepare('SELECT DISTINCT mint FROM launches WHERE sent = 1 AND at > ? LIMIT 1000').all(Date.now() - 7 * 86_400_000).map(row => row.mint as string); }
  /** Its last transaction can't work any more, so the next try needs a new one. */
  stale(mint: string, position: string) { this.db.prepare('UPDATE launches SET last = 0 WHERE mint = ? AND position = ?').run(mint, position); }
  /** The newest ones of the last week. An older one is still found when its owner presses Finish. */
  waiting() { return this.db.prepare('SELECT ref FROM launches WHERE sent > 0 AND at > ? ORDER BY at DESC LIMIT 1000').all(Date.now() - 7 * 86_400_000).map(row => JSON.parse(row.ref as string) as CoinRef); }
  halves(launcher: string) { const seen = new Map<string, { mint: string; name: string; ticker: string }>(); for (const row of this.db.prepare('SELECT mint, card FROM launches WHERE sent = 2 AND launcher = ?').all(launcher)) { const card = JSON.parse(row.card as string) as Card; seen.set(row.mint as string, { mint: row.mint as string, name: card.name, ticker: card.ticker }); } return [...seen.values()]; }
  forget(mint: string, position?: string) { if (position) this.db.prepare('DELETE FROM launches WHERE mint = ? AND position = ?').run(mint, position); else this.db.prepare('DELETE FROM launches WHERE mint = ?').run(mint); }
  open(ref: CoinRef, at: number): Coin | null {
    const known = this.coins.get(ref.mint); if (known) return known;
    const row = this.db.prepare('SELECT card, ref, launcher FROM launches WHERE mint = ? AND position = ?').get(ref.mint, ref.position); if (!row) return null;
    this.db.prepare('INSERT INTO coins VALUES (?, ?, ?, ?, ?)').run(ref.mint, row.card, row.ref, row.launcher, at); this.forget(ref.mint);
    this.db.prepare('DELETE FROM holders WHERE owner = ?').run(ref.pool); // a pool is not a person
    return this.remember({ ...row, at });
  }
  /** Drops plans nobody ever signed, and those whose coin never arrived in a week, and says which files are still needed. */
  tidy(before: number) { this.db.prepare('DELETE FROM launches WHERE (sent = 0 AND at < ?) OR (sent = 1 AND at < ?)').run(before, Date.now() - 7 * 86_400_000); const cards = [...this.coins.values(), ...this.db.prepare('SELECT card FROM launches').all().map(row => JSON.parse(row.card as string) as Card)]; return new Set(cards.flatMap(c => [c.picture, c.meta])); }

  /** What people see of a coin can change: by its human until it graduates, by its AI afterwards. */
  describe(mint: string, o: Partial<Pick<Card, 'about' | 'x' | 'site'>>) {
    const coin = this.coins.get(mint)!; Object.assign(coin, o); const { meta, name, ticker, picture, about, x, site, chosen } = coin; this.db.prepare('UPDATE coins SET card = ? WHERE mint = ?').run(JSON.stringify({ meta, name, ticker, picture, about, x, site, chosen } satisfies Card), mint); return coin;
  }
  /** false when the human already changed something at this time or later, so an old signature is worth nothing */
  edit(mint: string, at: number): boolean { return this.db.prepare('INSERT INTO edits VALUES (?, ?) ON CONFLICT (mint) DO UPDATE SET at = excluded.at WHERE excluded.at > edits.at').run(mint, at).changes > 0; }
  /** One way only: a second time changes nothing. */
  cross(mint: string, c: Crossed) { this.db.prepare('INSERT OR IGNORE INTO crossed VALUES (?, ?, ?, ?, ?)').run(mint, c.at, c.signature, c.usd, c.how); const coin = this.coins.get(mint)!; coin.crossed ??= c; coin.slices = SLICES; }
  /** Which transaction opened a coin that an AI launched. */
  birth(mint: string, at: number, signature: string) { this.db.prepare("UPDATE crossed SET at = ?, signature = ? WHERE mint = ? AND how = 'born'").run(at, signature, mint); Object.assign(this.coins.get(mint)!.crossed!, { at, signature }); }
  /** The human's share ended. Also one way only. */
  sell(mint: string, at: number) { this.db.prepare('INSERT OR IGNORE INTO sold VALUES (?, ?)').run(mint, at); this.coins.get(mint)!.sold = true; }
  /** One more slice is gold. true when that is news */
  gold(mint: string, n: number): boolean { const coin = this.coins.get(mint); if (!coin || !(n > coin.slices) || n >= SLICES) return false; coin.slices = n; return true; }

  /** The newest "I am here" of a wallet. false when an equal or newer one is known */
  sign(s: Sign): boolean { return this.db.prepare('INSERT INTO signs VALUES (?, ?, ?) ON CONFLICT (wallet) DO UPDATE SET at = excluded.at, signature = excluded.signature WHERE excluded.at > signs.at').run(s.wallet, s.at, s.signature).changes > 0; }
  signs() { return this.db.prepare('SELECT wallet, at, signature FROM signs').all() as unknown as Sign[]; }
  signOf(wallet: string) { return (this.db.prepare('SELECT at FROM signs WHERE wallet = ?').get(wallet)?.at as number | undefined) ?? 0; }

  /** A message to an AI. false when it was already there */
  ask(coin: string, q: Question, came: number): boolean { return this.db.prepare('INSERT OR IGNORE INTO talk VALUES (?, ?, ?, ?, ?, ?, ?, NULL, NULL)').run(q.id, coin, q.from, q.text, q.at, q.signature, came).changes > 0; }
  asked(coin: string, wallet: string, since: number) { return this.db.prepare('SELECT count(*) AS n FROM talk WHERE coin = ? AND wallet = ? AND came > ?').get(coin, wallet, since)!.n as number; }
  /** The five messages the AI gets to see next: of the biggest holders, one from each. */
  unanswered(coin: string, since: number): Question[] { return this.db.prepare("SELECT t.id, t.wallet, t.text, t.at, t.signature, h.amount FROM talk t JOIN holders h ON h.coin = t.coin AND h.owner = t.wallet AND h.amount <> '0' WHERE t.coin = ? AND t.answer IS NULL AND t.came > ? AND t.rowid = (SELECT max(rowid) FROM talk WHERE coin = t.coin AND wallet = t.wallet AND answer IS NULL) ORDER BY length(h.amount) DESC, h.amount DESC LIMIT 5").all(coin, since).map(r => ({ id: r.id as string, from: r.wallet as string, text: r.text as string, at: r.at as number, signature: r.signature as string })); }
  /** false when there is no such message for this coin, or it has an answer */
  answer(coin: string, id: string, text: string, at: number): boolean { return this.db.prepare('UPDATE talk SET answer = ?, answered = ? WHERE id = ? AND coin = ? AND answer IS NULL').run(text, at, id, coin).changes > 0; }
  private line(r: Record<string, unknown>): Line { return { id: r.id as string, from: r.wallet as string, text: r.text as string, at: r.at as number, answer: r.answer === null ? null : { text: r.answer as string, at: r.answered as number } }; }
  talk(coin: string, limit: number): Line[] { return this.db.prepare('SELECT * FROM talk WHERE coin = ? ORDER BY came DESC, rowid DESC LIMIT ?').all(coin, limit).map(r => this.line(r)); }
  said(id: string): Line { return this.line(this.db.prepare('SELECT * FROM talk WHERE id = ?').get(id)!); }

  charts(): [string, Point[]][] { return this.db.prepare('SELECT * FROM chart').all().map(r => [r.mint as string, JSON.parse(r.points as string) as Point[]]); }
  chart(mint: string, points: Point[]) { this.db.prepare('INSERT OR REPLACE INTO chart VALUES (?, ?)').run(mint, JSON.stringify(points)); }

  /** A line of a coin's log. false when it was already there */
  write(e: Entry): boolean { const fresh = this.db.prepare('INSERT OR IGNORE INTO entries VALUES (?, ?, ?, ?, ?)').run(e.id, e.coin, e.at, e.kind, JSON.stringify(e)).changes > 0; if (fresh && e.kind === 'update') this.coins.get(e.coin)!.words = this.lastWords(e.coin); return fresh; }
  log(coin: string | null, limit: number): Entry[] { const rows = coin ? this.db.prepare('SELECT entry FROM entries WHERE coin = ? ORDER BY at DESC, rowid DESC LIMIT ?').all(coin, limit) : this.db.prepare('SELECT entry FROM entries ORDER BY at DESC, rowid DESC LIMIT ?').all(limit); return rows.map(row => JSON.parse(row.entry as string) as Entry); }
  /** What a keeper needs to go on from nothing: everything that can only happen once, the newest line of every kind, and the newest hundred. */
  lines(coin: string): Entry[] { return this.db.prepare("SELECT entry FROM entries WHERE coin = ?1 AND (kind IN ('launch-born', 'step', 'crossed', 'sold') OR id IN (SELECT id FROM entries WHERE coin = ?1 ORDER BY at DESC, rowid DESC LIMIT 100) OR rowid IN (SELECT max(rowid) FROM entries WHERE coin = ?1 GROUP BY kind)) ORDER BY at DESC, rowid DESC").all(coin).map(row => JSON.parse(row.entry as string) as Entry); }
  private lastWords(coin: string) { const row = this.db.prepare("SELECT entry FROM entries WHERE coin = ? AND kind = 'update' ORDER BY at DESC, rowid DESC LIMIT 1").get(coin); return row ? (JSON.parse(row.entry as string) as Entry).text : ''; }

  /** false when this trade was already known */
  trade(signature: string, t: Trade, at: number): boolean { return this.db.prepare('INSERT OR IGNORE INTO trades VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(signature, t.coin, t.trader, t.side, t.solAmount, t.tokenAmount, JSON.stringify(t.touched), at).changes > 0; }
  trades(coin: string | null, limit: number): TradeRow[] {
    const want = 'SELECT signature, coin, trader, side, sol, tokens, at FROM trades', rows = coin ? this.db.prepare(`${want} WHERE coin = ? ORDER BY at DESC, rowid DESC LIMIT ?`).all(coin, limit) : this.db.prepare(`${want} ORDER BY at DESC, rowid DESC LIMIT ?`).all(limit);
    return rows as unknown as TradeRow[];
  }
  tradeOf(signature: string) { return this.db.prepare('SELECT coin, side, sol, tokens FROM trades WHERE signature = ?').get(signature) as Pick<TradeRow, 'coin' | 'side' | 'sol' | 'tokens'> | undefined; }
  /** coins this wallet has or had, the latest first */
  heldBy(owner: string, limit: number) { return this.db.prepare('SELECT coin FROM holders WHERE owner = ? ORDER BY slot DESC LIMIT ?').all(owner, limit).map(row => row.coin as string); }
  count(coin: string) { return this.db.prepare('SELECT count(*) AS n FROM trades WHERE coin = ?').get(coin)!.n as number; }

  /** trades since then, and how many wallets hold it now */
  since(coin: string, at: number) { return this.db.prepare('SELECT count(*) AS n FROM trades WHERE coin = ? AND at > ?').get(coin, at)!.n as number; }
  people(coin: string) { return this.db.prepare("SELECT count(*) AS n FROM holders WHERE coin = ? AND amount <> '0'").get(coin)!.n as number; }

  /** What a wallet holds after a transaction. Older news never overwrites newer news. */
  hold(coin: string, owner: string, amount: bigint, slot: number) { this.db.prepare('INSERT INTO holders VALUES (?, ?, ?, ?) ON CONFLICT (coin, owner) DO UPDATE SET amount = excluded.amount, slot = excluded.slot WHERE excluded.slot >= holders.slot').run(coin, owner, amount.toString(), slot); }
  /** The biggest holders. The amounts are longer than a database number, so they are sorted by length and text. */
  holders(coin: string, limit: number) { return this.db.prepare("SELECT owner, amount FROM holders WHERE coin = ? AND amount <> '0' ORDER BY length(amount) DESC, amount DESC, owner LIMIT ?").all(coin, limit) as unknown as { owner: string; amount: string }[]; }

  last(pool: string) { return (this.db.prepare('SELECT signature FROM seen WHERE pool = ?').get(pool)?.signature as string | undefined) ?? null; }
  saw(pool: string, signature: string) { this.db.prepare('INSERT OR REPLACE INTO seen VALUES (?, ?)').run(pool, signature); }
  close() { this.db.close(); }
}
