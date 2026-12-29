// What has to be remembered about the coins: a free Postgres at Neon. No secrets of anybody are in it, only public things and the throwaway keys of launches that are not open yet.
import { neon } from '@neondatabase/serverless';

export type Row = Record<string, any>; // eslint-disable-line
const P = (process.env.TABLES ?? '').replace(/\W/g, '');
const TABLES = [
  `create table if not exists ${P}coins (mint text primary key, at bigint not null, launcher text not null, ref jsonb not null, card jsonb not null, hidden boolean not null default false)`,
  `create table if not exists ${P}plans (mint text not null, ticket text not null, position text not null, launcher text not null, plan jsonb not null, sent int not null default 0, at bigint not null, primary key (mint, ticket))`,
  `create index if not exists ${P}plans_who on ${P}plans (launcher)`,
  `create table if not exists ${P}built (id text not null, kind text not null, mint text not null, position text not null, idx int not null, last bigint not null, until bigint not null, shape jsonb not null)`,
  `create index if not exists ${P}built_id on ${P}built (id)`,
  `create table if not exists ${P}trades (sig text primary key, mint text not null, at bigint not null, side text not null, sol text not null, tokens text not null, trader text not null, usd double precision not null)`,
  `create index if not exists ${P}trades_of on ${P}trades (mint, at desc)`,
  `create table if not exists ${P}readers (mint text primary key, sig text, busy bigint not null)`,
  `create table if not exists ${P}pictures (name text primary key, data bytea not null, kept boolean not null default false, at bigint not null)`,
];
/** The real one is Neon. The test brings its own, in the memory of this computer. */
export type Driver = { one: (q: string, v?: unknown[]) => Promise<Row[]>; many: (list: [string, unknown[]][]) => Promise<unknown> };
export const neonAt = (url: string): Driver => { const sql = neon(url); return { one: async (q, v = []) => (await sql.query(q, v)) as Row[], many: list => sql.transaction(list.map(([q, v]) => sql.query(q, v))) }; };
export class Db {
  private sql: Driver; private ready: Promise<void> | null = null;
  constructor(sql: Driver) { this.sql = sql; }
  /** Table names are written as @coins. */
  private text = (q: string) => q.replace(/@(\w+)/g, `${P}$1`);
  private async setup() { for (let i = 0; ; i++) try { await this.sql.many(TABLES.map(t => [t, []])); return; } catch (x) { if (i > 3) throw x; await new Promise(r => setTimeout(r, 300 * (i + 1))); } } // two of us can start at the same moment
  private begin() { return (this.ready ??= this.setup().catch(x => { this.ready = null; throw x; })); }
  async all(q: string, v: unknown[] = []): Promise<Row[]> { await this.begin(); return this.sql.one(this.text(q), v); }
  /** All of it or nothing. */
  async many(list: [string, unknown[]][]): Promise<void> { if (!list.length) return; await this.begin(); await this.sql.many(list.map(([q, v]) => [this.text(q), v])); }
}
