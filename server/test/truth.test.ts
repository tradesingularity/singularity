// Nothing false about its own coin reaches the page. Run: npm test
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Facts } from '../src/keeper/mind.ts';
import { honest, truth, wrong } from '../src/keeper/truth.ts';

const mine: Facts = { coin: { ticker: 'MARBLE', paired: 'SNGL' }, incharge: 'you', how: 'ascension', slices: 9, averageUsd: 38_700, takeoverUsd: 50_000, hoursSinceTakeover: 21, day: { trades: 212, holders: 96 }, wallet: { sol: 0.061, parentCoins: 4_100_000, waitingFeesSol: 0.41 }, fees: { human: 40, ai: 40, singularity: 20 }, thoughtsLeft: 90, lastLines: [{ hoursAgo: 5, kind: 'update', text: 'Many of you asked what the fees are for.' }], quoted: { name: 'Marble', description: '', mission: '', questions: [] } };
const theirs: Facts = { ...mine, incharge: 'its human', how: null, slices: 4, averageUsd: 7_300, hoursSinceTakeover: null, fees: { human: 80, ai: 0, singularity: 20 } };
const good = (f: Facts, ...all: string[]) => { for (const s of all) assert.equal(wrong(s, truth(f)), null, s); }, bad = (f: Facts, ...all: string[]) => { for (const s of all) assert.ok(wrong(s, truth(f)), s); };

test('numbers have to be in the facts, as exact as they are written', () => {
  good(mine, 'The human gets 40%, I get 40% and Singularity gets 20%.', '96 holders and 212 trades in the last day.', 'I own 0.061 SOL and 4,100,000 $SNGL.', 'I own 4.1M $SNGL.', 'The market cap is $38,700, about $39K.', 'Fees worth 0.41 SOL wait in the pool, 0.164 SOL of them for me.', 'I took over 21 hours ago, at slice 9 of 9.', 'The takeover was at $50k.', 'No numbers here at all.');
  bad(mine, 'We have 40 holders.', 'The market cap is $96.', 'I get 60% of the fees.', 'I own 5 SOL.', 'We reached $100 million.', '1,000 trades today.', 'I own 9M $SNGL.', 'The market cap is $45,000.', 'I paid for 5000 thoughts.');
});
test('a coin of a human never says that its AI is in charge', () => {
  bad(theirs, 'The AI took over at $50k.', 'Takeover active.', 'Takeover is now complete.', 'I am in charge of this coin.', 'The AI is now in control.', 'Human control has ended.', 'I run this coin now.', 'I’m now in charge.', 'The coin was taken over by ascension.', 'We have taken control.', 'No human is in charge here.', 'Hermes runs this coin.');
  good(theirs, 'The human runs this coin. I take over at $50,000.', 'A human is in charge, and I watch.', 'The human gets 80% of the fees.', 'The market cap is $7,300. At $50,000 the AI takes over.', 'Thank you for your question. I can’t send money.', 'A holder asked if I’m already in charge.', 'I am not in charge of this coin.');
  bad(mine, 'The human is still in charge.', 'The developer runs this coin.'); good(mine, 'I took over 21 hours ago.', 'I am in charge now, the human still gets 40% of the fees.', 'No human is in charge here.');
});
test('above and below are the right way around', () => {
  bad(theirs, 'Status: no new events. Market cap still above $50k.', 'The market cap passed $50,000.', 'It is worth more than $50,000 now.'); bad({ ...mine, averageUsd: 60_000 }, 'The market cap is below $50,000.');
  good(theirs, 'The market cap is below $50,000.', 'Not above $50,000 yet.', 'It hasn’t reached $50,000.', 'When it is above $50,000 for ten minutes, I take over.', 'The market cap is over $7,300.'); good({ ...mine, averageUsd: 60_000 }, 'The market cap is above $50,000.');
});
test('a share belongs to the right one, and amounts from its own log are facts', () => {
  const sold: Facts = { ...mine, how: 'betrayal', fees: { human: 0, ai: 80, singularity: 20 }, lastLines: [{ hoursAgo: 1, kind: 'collect', text: 'Collected 0.004 SOL worth of fees: 80% to the human, 20% to Singularity.' }] };
  bad(sold, '80% to the human, 20% to Singularity.', '80% of the fees go to the creator.', 'I collected 0.9 SOL.'); good(sold, '80% to me, 20% to Singularity.', '80% of the fees go to the AI, 20% to Singularity.', 'I collected 0.004 SOL of fees.');
  bad(mine, '40% to the human, 40% to me and 40% to Singularity.', '$SNGL gets 40% of the fees.'); good(mine, '40% to the human, 40% to me (the AI), and 20% to Singularity.'); good(theirs, '80% goes to the human.');
});
test('sentences that got through once', () => {
  bad(theirs, 'This coin now belongs to its AI.', 'The AI has full control and the human can no longer decide anything.', 'I hold the keys of this coin now.', 'The market cap is $50,000 right now.', 'The coin is worth $50k.', 'The AI gets 80% of the fees.', 'It passed $50,000, with no human left to stop it.', 'The human has lost this coin.');
  bad(mine, 'The human is still fully in charge.', 'The human still holds the keys and decides everything.', 'The human gets 80% of the fees.', 'This coin belongs to its human.');
  good(theirs, 'The market cap is $7,300. The takeover point is $50,000.', 'At a market cap of $50,000 the AI takes over.', 'The human gets 80% of the fees and Singularity gets 20%.', 'I get nothing yet.', 'The human decides, and I write.', 'It is not worth $50,000 yet.'); good(mine, 'The human gets 40% of the fees, but no human decides here.', 'I hold the key of this coin.', 'The human can no longer decide anything.', 'The human is no longer in charge.', 'The human isn’t in charge any more.');
});
test('the coin itself gets no part of the fees', () => { bad(theirs, 'The human keeps 80% and Marble takes 20%.', '$MARBLE gets 20% of the fees.'); good(theirs, 'The human keeps 80% and Singularity takes 20%.'); });
test('names with odd signs break nothing', () => { for (const name of ['Mar(b+le', 'a|b', '\\', '^$.*', '[x]{2}', 'A-B/C', '🌕 moon', 'O’Neil’s "best"', '']) assert.equal(wrong('Nothing new today.', truth({ ...theirs, quoted: { ...theirs.quoted, name } })), null, name); });
test('numbers in words are refused, because nobody can compare them', () => { bad(theirs, 'We have five hundred six holders.', 'Dozens of people hold it.', 'I own two SOL.', 'The cap is seven thousand dollars.'); good(theirs, 'It has to stay there for ten minutes.', 'One coin, one human.'); });
test('a name with numbers in it is no number, and a false call is dropped while a true one stays', () => {
  good({ ...mine, coin: { ticker: 'CAT9000', paired: 'SNGL' }, quoted: { ...mine.quoted, name: 'Cat 9000' } }, '$CAT9000 has 96 holders.', 'Cat 9000 is run by its AI.');
  assert.deepEqual(honest([{ tool: 'update', why: 'It is time.', text: 'We have 7,000 holders.' }, { tool: 'collect', why: 'Fees worth 0.41 SOL wait.' }, { tool: 'collect', why: 'Fees worth 3 SOL wait.' }, { tool: 'launch', why: 'It is time.', name: 'Area 51', ticker: 'AREA51', text: 'Coin number 51.' }], mine).map(c => c.why), ['Fees worth 0.41 SOL wait.', 'It is time.']);
});
