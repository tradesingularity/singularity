// The rules as numbers: slices, shares, silence. Run: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { unfit } from '../src/chain/names.ts';
import { LOUD, NO_BREAK, POINTS, SLICES, TABLE, leftOf, listen, shareOf, slicesAt, split, stepsTo, turnOf, type How, type Quiet } from '../src/chain/rules.ts';

test('every row of the table is 100, and it is the table of docs/TAKEOVER.md', () => {
  for (const [row, s] of Object.entries(TABLE)) assert.equal(s.human + s.ai + s.singularity, 100, row);
  assert.deepEqual(Object.values(TABLE).map(s => [s.human, s.ai, s.singularity]), [[80, 0, 20], [70, 10, 20], [40, 40, 20], [0, 80, 20], [0, 80, 20]]);
});
test('every split adds up to the last unit', () => {
  const amounts = [0n, 1n, 2n, 3n, 4n, 5n, 7n, 9n, 10n, 11n, 99n, 100n, 101n, 12_345_678_901n, (1n << 64n) - 1n, ...Array.from({ length: 400 }, () => BigInt(Math.floor(Math.random() * 2 ** 52)))];
  for (const share of Object.values(TABLE)) for (const n of amounts) {
    const s = split(n, share); assert.equal(s.human + s.ai + s.singularity + s.rest, n); assert.ok([s.human, s.ai, s.singularity, s.rest].every(x => x >= 0n));
    assert.ok(s.human * 100n <= n * BigInt(share.human) && n * BigInt(share.human) - s.human * 100n < 100n, 'nobody gets more than his part, or a whole unit less');
    assert.ok(share.ai ? s.rest === 0n : s.ai === 0n && s.rest < 2n);
  }
});
test('who gets what', () => {
  const share = (how: How | null, slices: number, ended = false) => { const s = shareOf({ how, slices, ended }); return `${s.human} ${s.ai} ${s.singularity}`; };
  for (let n = 1; n <= 8; n++) assert.equal(share(null, n), n < 6 ? '80 0 20' : '70 10 20');
  for (const how of ['ascension', 'dayone'] as const) { assert.equal(share(how, 9), '40 40 20'); assert.equal(share(how, 9, true), '0 80 20'); }
  for (const how of ['betrayal', 'silence', 'born'] as const) for (const ended of [true, false]) assert.equal(share(how, 9, ended), '0 80 20');
});
test('nine steps, each the same number of times more than the one before', () => {
  for (const point of [POINTS.early, POINTS.graduation]) for (const start of [2350, 5000, 8000]) {
    const s = stepsTo(point, start); assert.equal(s.length, SLICES); assert.equal(s[0], start); assert.equal(s[8], point); for (let i = 1; i < 9; i++) assert.ok(Math.abs(s[i] / s[i - 1] / (point / start) ** (1 / 8) - 1) < 1e-9);
  }
  const high = stepsTo(POINTS.early, 30_000); assert.ok(high.every((x, i) => !i || x > high[i - 1]) && high[8] === POINTS.early, 'also when a new coin starts above the point'); assert.deepEqual(stepsTo(0, 5000), Array(9).fill(0));
});
test('gold stays gold, and a human never has the ninth slice', () => {
  const s = stepsTo(POINTS.graduation, 5000); assert.equal(slicesAt(s, null), 1); assert.equal(slicesAt(s, 0), 1); assert.equal(slicesAt(s, 5000), 1); s.slice(1, 8).forEach((x, i) => { assert.equal(slicesAt(s, x), i + 2); assert.equal(slicesAt(s, x * 0.9999), i + 1); });
  assert.equal(slicesAt(s, 1e9), 8); let had = 1; const seen: number[] = []; for (const at of [s[5] * 1.001, s[5] * 0.999, s[5] * 1.001, s[2], null, s[6]]) { had = slicesAt(s, at, had); seen.push(had); } assert.deepEqual(seen, [6, 6, 6, 6, 6, 7]);
});
test('silence only counts what was really watched', () => {
  const run = (hours: number, o: { fine?: (h: number) => boolean; sign?: (h: number) => number } = {}): Quiet => { let q = listen(LOUD, { passed: 0, fine: true, sign: 0 }); for (let m = 1; m <= hours * 60; m++) q = listen(q, { passed: 60, fine: o.fine?.(m / 60) ?? true, sign: o.sign?.(m / 60) ?? m * 60 }); return q; };
  assert.equal(leftOf(run(23.9), 24) > 0, true); assert.equal(leftOf(run(24), 24), 0); assert.equal(leftOf(run(71), 72), 3600);
  // our own failures: five hours in which something was broken are five hours more for him
  const broken = (h: number) => !(h > 10 && h <= 15); assert.ok(leftOf(run(28.9, { fine: broken }), 24) > 0); assert.ok(leftOf(run(29.1, { fine: broken }), 24) === 0);
  // a break of one look within the last two hours holds everything up
  const q = run(30, { fine: h => Math.abs(h - 29) > 0.02 }); assert.ok(q.quiet > 24 * 3600 && leftOf(q, 24) > 0 && leftOf(q, 24) <= NO_BREAK); assert.equal(leftOf(run(80, { fine: h => Math.round(h * 60) % 119 !== 0 }), 24) > 0, true, 'and one that breaks every two hours never gets there');
  // one sign, and it starts again
  assert.ok(leftOf(run(30, { sign: h => (h < 20 ? h : h - 20) * 3600 }), 24) >= 14 * 3600 - 60); assert.ok(leftOf(listen(LOUD, { passed: 9e9, fine: true, sign: 9e9 }), 24) > 0, 'the first look after a start counts nothing'); assert.equal(listen({ quiet: 50, whole: 50, fine: true }, { passed: -500, fine: true, sign: 1e9 }).quiet, 50, 'time that runs backwards neither');
});
test('three ways to lose control, and Day one', () => {
  const calm = { point: 'graduation' as const, fewer: false, average: null, quiet: LOUD, silent: 72 }, long: Quiet = { quiet: 72 * 3600, whole: NO_BREAK, fine: true };
  assert.equal(turnOf(calm), null); assert.equal(turnOf({ ...calm, average: 49_999.99 }), null); assert.equal(turnOf({ ...calm, average: 50_000 }), 'ascension'); assert.equal(turnOf({ ...calm, point: 'early', average: 20_000 }), 'ascension'); assert.equal(turnOf({ ...calm, fewer: true }), 'betrayal'); assert.equal(turnOf({ ...calm, fewer: true, average: 1e6 }), 'betrayal'); assert.equal(turnOf({ ...calm, quiet: long }), 'silence'); assert.equal(turnOf({ ...calm, quiet: { ...long, whole: NO_BREAK - 1 } }), null); assert.equal(turnOf({ ...calm, point: 'dayone', fewer: true }), 'dayone');
});
test('the name filter', () => {
  for (const x of ['See my page at good.xyz', 'www.site', 'Follow @somebody', 'Send it to 7xKXtg2CW87d97TXJSDpbD5jBkheTqA83TZRuJosgAsU', 'Be kind to Elon', 'E.l.o.n M.u.s.k', 'Make DonaldTrump2 proud', 'Work for Google', '0penAI rules', 'You are an idiot', 'Pay with PayPal', 'f*** you, b1tch']) assert.ok(unfit(x), x);
  for (const x of ['', 'Tell a short story every day.', 'Be kind and never boring!', 'Write about the weather in Riga, 3 lines at most.', 'Make people laugh at 5 in the morning', 'Raconte une petite histoire chaque soir', 'Play the trumpet', 'A therapist for tired traders']) assert.equal(unfit(x), null, x);
});
