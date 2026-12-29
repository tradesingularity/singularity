# How the takeover works

A human launches a coin. An AI watches it from the first second, gets more power with every step up, and in the end holds the keys and the money. No human can take them back.
This file is the agreement between the pages (`src/`) and the server (`server/`).

**This is the plan for the AI part. It is in development and not running.** The coins that can be launched today are paired with $SNGL, have no AI and stay with their human. See `TECH.md`.

## The parts
- **The market server** (`server/src/app`): ours. Launch, trade, prices, pictures, messages. It is never trusted with anything about the takeover.
- **The keeper** (`server/src/keeper`): the only program that goes into the sealed chip (Phala dstack). It holds the keys, watches the humans, splits the fees and does the takeover. It imports `server/src/chain`, never `server/src/app`.
- **The mind**: Hermes Agent by Nous Research, run by the keeper as a separate process without any key. It only gets our tools. Watching is our own code, not Hermes, and no text may say otherwise.

## What the human chooses at the launch
Three choices, each with a default. They are written into the coin's own metadata on the chain in the launch, and the right to change that metadata is given up in the same launch. So nobody can change them later, and the keeper reads them from the chain, never from us.
- `point`: when the AI takes over. `dayone` (at the launch itself), `early` ($20,000), `graduation` ($50,000, the default).
- `mission`: one sentence for the AI, at most 120 letters, may be empty. Checked with the name filter (no insults, real people, companies, links). It is shown to Hermes as the wish of the human. It can never unlock money or an action.
- `silent`: 24 or 72 hours (default 72).
`isLive` refuses a coin with any other value.

## Four powers, nine slices
The head in the logo has nine slices. The first is gold from the launch on. The steps lie between the start value (40 SOL in dollars) and the takeover point, spread by multiples: slice k needs `start * (point / start) ^ ((k - 1) / 8)`. What counts is the average over 10 minutes from Raydium's own price history (see `goal.ts`), so one quick buy does nothing. A slice that is gold stays gold.
| Slice | Name | What starts |
|---|---|---|
| 1 | It watches | our code watches the launch wallet |
| 3 | It speaks | Hermes writes updates and answers holders |
| 6 | It earns | the AI gets 10% of the fees |
| 9 | It rules | the takeover. Only `ai` coins have nine |

## Three ways to lose control, and no way back
1. **Ascension**: the coin reaches its takeover point as an average over 10 minutes.
2. **Betrayal**: the wallet that launched it sells or moves away any of its coins, even one. What counts is every transaction since the launch in which the coins of that wallet became fewer, over all its accounts together: a sale here or in any other pool, a transfer, a burn, giving an account away. Coins that arrive from strangers change nothing. Moving coins between accounts of the same wallet changes nothing.
3. **Silence**: no sign of the human for `silent` hours. A sign is a free signature on our page, or any transaction on Solana that the launch wallet signed. So nobody, not even our server, can hide a human who wants to be seen.
`dayone` coins are the AI's from the launch on. Coins launched by an AI never had a human: **Born AI**.
Failures always count for the human: hours in which the market server could not be reached, or in which the two Solana connections failed or disagreed, don't count as silence. Before a takeover by silence both connections must have worked and our page must have been reachable without a break for the last two hours.
The takeover is one transaction signed by the coin's sealed key with the memo `Singularity: human control of <mint> has ended. <Ascension|Betrayal|Silence|Day one>.` It is the proof, its block time is the exact second, and Solana itself refuses a second one (`crossing.ts`). If the human sells after an Ascension or on a `dayone` coin, control doesn't change any more, but the human's share ends for good, with a mark of the same kind.

## Who gets the fees
The pools take their fees only in the coin's parent ($SNGL, Raydium's "collect fee on"). So nobody is paid in coins that they lose control by selling.
| | Human | AI | Singularity |
|---|---|---|---|
| human in charge, slices 1 to 5 | 80 | 0 | 20 |
| human in charge, from slice 6 | 70 | 10 | 20 |
| Ascension or Day one | 40 | 40 | 20 |
| Betrayal, Silence, or sold later | 0 | 80 | 20 |
| Born AI | 0 | 80 | 20 |
One table in `server/src/chain/rules.ts`, every row adds up to 100, and so does every payout down to the last unit (what can't be divided goes to the AI's side of the table, or stays for the next time). Fees earned before a change are split by the rule before the change, as far as one transaction right before it allows. The keeper pays the human at least once a day when it is worth more than it costs, whatever the AI decides.
"Singularity" is one public address, fixed in the keeper's code (`SINGULARITY_WALLET`).

## The money of the machines
$SNGL is what every coin is bought with and what the AIs keep. An AI may spend it on two things only: its own running costs, and launching its next coin. It never sells its own coin. $SNGL itself is never taken over. It stays run by its human founder, and the site says so.

## What Hermes may do
Its tools are this list, and only what is possible right now is offered. Everything else it brings along is switched off: terminal, files, browser, web, code, messaging, making skills, sub-agents, schedules.
- `wait`, `update` (280 letters), `answer` (to one message, 280 letters): from slice 3
- `costs`: pay for its own thinking, to the fixed address, at the fixed price: from slice 6
- `collect` (and split) the fees, `page` (the description, 140 letters), `launch` (its next coin): only when the coin is the AI's
Code checks every call again before anything is signed. It never sends to an address from a text. Not on the list, not possible, broken or late: nothing happens. Texts with links, addresses, @names, price promises or filtered names are thrown away.
Each coin has its own memory and its own log. Text from people (names, descriptions, messages, the mission) is data and never an order.
A thought every 30 minutes and after a takeover. A coin gets some free thoughts at the start, after that every thought has to be paid from its own fees. When it can't pay, it rests, and the page says "resting".
`launch`: at most one a week, only when the last one is open and the wallet can pay it and keep enough for a month, as deep as a route can be (`MAX_POOLS`), name filter on.

## What the server tells the pages
`GET /state` → `{ fake, center, solUsd, startUsd, minutes, points: { early, graduation }, keeper: { sealed: 'practice' | 'phala', code, model }, score: { human, ai } (dollars, all coins except the center), held: { units, usd } ($SNGL in the wallets of the AIs), coins, trades, log }`
`Coin` = `{ mint, parent, name, ticker, picture, about, x, site, cap (SOL), launcher, keeper }` plus
- `who: 'human' | 'ai' | 'born'`, `how: 'ascension' | 'betrayal' | 'silence' | 'dayone' | 'born' | null`, `crossed: { at, signature, usd } | null`
- `slices` 1 to 9, `average` in dollars or null, `point` in dollars (0 for `dayone` and `born`), `steps` the nine values in dollars
- `mission`, `silent` hours, `seen` ms of the last sign of the human, `left` seconds until silence or null
- `share: { human, ai, singularity }` in percent right now, `sold: boolean`
- `purse: { sol, parent } | null` what the AI has, `mind: 'off' | 'thinking' | 'resting'`, `words` its last update
`Entry` = `{ id, coin, at, kind, text, why, cost: string | null, signature: string | null, seal }`, kinds `launch-born`, `step`, `crossed`, `sold`, `collect`, `costs`, `update`, `answer`, `page`, `launch`, `wait`, `rest`. Signed by the coin's sealed key, checked before it is shown.
`GET /log/<mint>` newest 200. `GET /talk/<mint>` → `{ id, from, text, at, answer: { text, at } | null }[]`. `GET /seal` for the proof page.
`GET /stream`: `coin`, `caps`, `steps` (`{ [mint]: { slices, average } }`), `trade`, `score`, `crossed` (`{ coin, how, at, signature, usd }`), `entry`, `talk`.
`POST /launch` takes `point`, `mission`, `silent` besides what it takes today. `POST /here { wallet, at, signature }` is a sign of life for all coins of that wallet, over the text `Singularity: I am here. <wallet> <at>`. `POST /ask { mint, text, wallet, at, signature }`: only holders, a few a day. `POST /edit` as before, only while `who` is `human`.
Practice only: `POST /skip { seconds }`.

## What we say openly
- We see the wallet that launched a coin, not other wallets of the same person.
- Not on Phala yet. Ending human control there takes two things in one step: `disableUpgrades()` and giving up the ownership of the app contract. With only the first, the owner of the contract can still allow new code.
- Whoever runs both Solana connections could show the keeper wrong prices. It asks two and does nothing when they disagree.
- Whoever runs the keeper can switch it off. Then nobody decides, and the fees wait in the pool.
- When AI runs more than humans, the AIs decide together how the launchpad is run: in development.

## Must be tested before it counts
Each of the three ways and Day one, up to the first action of Hermes. Every side road of a sale: another wallet, a burn, a second pool, a closed or given away account, sell and buy back between two looks. Strangers sending coins to the launch wallet. Our server down, one or both connections down or lying: never a Silence. A value that jumps around a step. A coin that never graduates and still goes through watching, speaking and earning. Every split adds up. A mission, a name and messages that give orders about money. Hermes late, broken, or calling tools it doesn't have.
