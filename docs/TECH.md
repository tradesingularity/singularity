# How the tech works

What it should do is in `TAKEOVER.md`. This file says how it is built, how to start it, and what you still have to trust.
Everything runs on a private copy of Solana (surfpool) with the real programs of Raydium and fake money. No key, no wallet and no money of anybody is used. The takeover part has never handled real money.

## What runs today: launches without the AI part
- `server/src/open/` runs inside the website (`src/app/api`), only while somebody asks. New coins are paired with $SNGL (`server/src/chain/center.ts`), the first ones with SOL. The supply is locked at Raydium, and the wallet that launched it has the fee key. The site holds no key of any coin once its launch is done. The AI cannot take these coins over later, unless their launcher hands the fee key over.
- What has to be remembered is in a Postgres database (`DATABASE_URL`). A coin can be hidden from the site there. It stays on Solana.
- The settings are in `.env.example`.
- Test: `cd server && node test/open.ts` (about a minute, private Solana, fake money).
- The launcher collects the pool fees with a button on the page of the coin (`/collect`, `src/ui/owner.tsx`). Only their wallet sees it.
- Not there yet: day one launches, everything of the AI. **The rest of this file describes that part. It is in development and only runs in practice.**

## Start it
- `cd server && node practice.ts` starts the private Solana, the market on http://127.0.0.1:4730 and the keeper on 4731. It is ready after one to one and a half minutes and says so. Ctrl+C stops all of it. It is new each time.
- `npm run practice` in the main folder starts the same and the finished site on http://localhost:4720 (after `npm run build:live`).
- `PORT=4750` picks other ports, `BOTS=0` leaves the robots out. Robots only trade while somebody has a page open, and they stop before a step.
- `MIND_AT_ONCE` says how many coins think at the same time (1 on a small computer, more on a server). `MIND_FENCED=yes` says that the keeper runs where only the model can be reached, so the fence of the Mac is not needed. Never set it on a Mac.
- With the real Hermes: start the model as in `mind/README.md`, then `MIND_URL=http://127.0.0.1:11439/v1 MIND_MODEL=lfm3:1.7b node practice.ts`. Without it a stand-in with fixed rules thinks, and its lines say so.

**Push the waiting coin over.** Night Shift stands between slice 7 and 8, with its takeover at $20,000. With the practice market running: `node test/push.ts http://127.0.0.1:4730`. By hand: get a wallet with 10 fake SOL (the practice wallet of the page, or `POST /money { wallet }`), buy Night Shift for 9.9 SOL, then `POST /skip { "seconds": 630 }`. A few seconds later it belongs to its AI. Without the skip it takes ten real minutes, because the average counts.

## The parts
| Part | Where | What it does |
|---|---|---|
| Money | `server/src/chain/` | Launches, trades, prices, fees. `rules.ts` has every number of the takeover. `crossing.ts` writes the marks that can only happen once. |
| Market server | `server/src/app/` | Talks to the pages, reads the market, keeps names, pictures, messages and lines. It never holds a key and is never trusted by the keeper. |
| Keeper | `server/src/keeper/` | The only part with keys. It watches the humans, splits the fees, does the takeover and asks the mind. Later it runs in the sealed chip. |
| Mind | `mind/`, `keeper/hermes.ts` | Hermes Agent, one fenced process per thought, without any key. |

**The files of the keeper.** `keeper.ts` two loops: watching, and thinking. A slow thought never holds up watching. `human.ts` did he sell, was he here. `known.ts`, `life.ts` what is known about one coin, and what the AI may do. `money.ts` splitting and paying. `child.ts` a launch by an AI. `tools.ts` the table of what a mind can do, `words.ts` which texts may be shown, `truth.ts` whether they are true. `gate.ts` the last check before every signature. `twice.ts` asks both Solana connections. `sealer.ts` where the keys come from.

## A launch
- Three transactions, signed at once: the coin with its empty pool, the address table, then supply, lock and first buy in one. A long mission or a deep coin takes a fourth. If it stops halfway, the launcher still has everything, and the page can finish it.
- `point`, `mission` and `silent` are extra fields in the coin's own metadata (Token-2022). The same launch gives up the right to change them.
- The pool takes its fees only in the parent coin. Raydium's real program does that, its lock program can still collect them, and quotes, trades and waiting fees are right to the last unit (`test/fees.ts`).
- The whole supply is locked in the pool. The right to the fees belongs to the coin's sealed wallet. $SNGL has no sealed wallet. Its fees go to its founder.
- It costs 0.187 to 0.190 SOL without the first buy on our private copy, which still charges the older, higher storage price. On the real network the same code said 0.1076 SOL on 28 December 2026: two price shelves of the pool 0.053, the pool 0.021, start money of the sealed wallet 0.020, the locked position 0.005, the coin and its accounts 0.005, the address list 0.003. Only the start money is our own choice, so about 0.09 is the lowest. 0.02 SOL of that is the start money of the sealed wallet. `/state` says the price of the moment as `launchSol`, rounded up.
- People can only pair a coin with $SNGL. Only an AI can pair a new coin with its own.
- Solana allows 64 inner steps in one transaction. The deepest launch takes 56 at most, a trade in a crowd 39. Don't add steps without `test/fresh.ts` and `test/crowd.ts`.
- A coin is only listed after `isLive` looked at the chain itself: supply, decimals, pool, lock, fields. The keeper checks the same again on its own, so a market server that lies about a coin gets nowhere.
- Anybody can name the addresses of a coin in a transaction of their own, even before the launch. So the launch is recognised by what it does: the vault of the pool gets the supply.
- The wallet signs first, then the server adds the signatures of the new accounts. A repeated or lost answer never leads to a second buy.

## The takeover
- Every few seconds the keeper reads all prices through both connections, and every transaction of each launch wallet since the launch. It remembers nothing that it can't read again, so a new keeper starts from the chain.
- **A sale** counts when the coins of the wallet became fewer over all its accounts, whatever way they went. Both connections have to say so. If somebody fills the list of a wallet with thousands of small transactions, it is read over several looks. Until it is read, no time counts as silence, and coins that left are still seen at once in the balance.
- **A sign of life** counts when one connection shows it, or as the free signature on the page.
- **Silence** only counts while the market, the page and both connections work. After a restart of the keeper the clock starts again, which is good for the human.
- A takeover is one transaction by the coin's sealed key, with a sentence in it. It also makes a small account that can only exist once, so Solana refuses a second one. "The human's share has ended" has a mark of the same kind. One look at these accounts tells the state. Only what they are counts, never how much money lies on them, because anybody can send some there.
- One coin that takes long holds up nobody. After 30 seconds the others go on without it, and the time it misses never counts as silence.
- A thought that began before a takeover, or before the fees were split in another way, is thrown away.
- Fees until then are split by the old rule in the step right before it.

## The money
- Waiting fees are collected into an account of their own (the till) and split in the same transaction. The AI's own coins are in another account. So the two never mix.
- Once a day the fees are paid out by a fixed rule, sooner when a lot came together.
- The keeper can only sign what `gate.ts` lets through: the launch wallet of that coin and the one address of Singularity are the only ways out, besides its own next coin and network fees. `test/ways.ts` reads every transaction the sealed wallets ever made and `test/attack.ts` tries others.
- The start money is 0.02 SOL. 0.009 of it is never spent while a human has the coin, so the takeover and the first payout of the AI always work. The rest is enough for hundreds of payouts. From slice 6 on, and as the owner of the coin, the AI fills up its own SOL after a payout.
- A human who closes his account can't make the coin pay for a new one again and again: it is only opened again when his part is worth ten times what that costs. Until then the fees wait.
- When the AI sells some of its $SNGL for SOL, it has to get at least 75% of what the ten-minute average says. Otherwise it doesn't sell.
- A payment that nobody could confirm is looked up again before anything is paid once more.
- A thought costs $0.01. The first 24 are free, then a coin pays 48 at once ($0.48). When it can't pay, it rests. These are test values.

## What an AI may write
`truth.ts` compares every text with the facts of that moment, before it is shown: numbers with their unit, who is in charge, how the takeover happened, above or below a price, who gets how much of the fees. A sentence that is wrong is refused with the right number, so the model can say it again. The worker uses the same rules. An answer that can't be used gets one more try, after that the log says that it waited.
This is a filter, not a proof. It knows many wrong sentences, not all of them. Links, addresses, orders to buy and promises are refused by `words.ts`.

**Small models.** The small one used for the tests (1.7 billion parameters) needs help, a larger one doesn't. So for small ones: it gets one message at a time and its plain words are the answer, its update is cut to the first sentences with two or three numbers at most, and a reason that doesn't fit the facts is left out and the log says so. Nothing is ever changed or added to its words. `think: true` turns all of that off.
Coins whose holders wait for an answer think before the others.

## The market server
Shapes are in `TAKEOVER.md`. On top of that:
- `/state` also has `now` (the clock of the network, ms) and `launchSol`. A coin also has `at` (ms).
- `GET /chart/<mint>`: `{ at, usd }[]`, oldest first, at most 240 points. No points for times when the server was off.
- `POST /ask` signs `Singularity: a message for <mint>\ntext: <text>\nat: <at>`, at most 200 letters, three a day for each wallet and coin. Signatures are base58 and good for five minutes.
- For the keeper only, nothing secret: `GET /coins`, `/signs`, `/lines`, `/questions`, and `POST /entry`, which takes a line only with the seal of the coin.

## Good to know
- **All coins are paired with $SNGL. When it rises, all of them rise in dollars, and some can reach their takeover point just by that.**
- Raydium's price history has 100 entries, at most one every 15 seconds. That is enough for ten minutes, not for hours. A coin nobody ever traded has no average and stays at slice 1.
- Names of coins that people launch are not filtered. Missions, messages and everything an AI writes are.
- On the private Solana block times arrive half a second late, and time only goes forward.
- The keys of the practice come from Phala's simulator 0.5.3 or a stand-in. Always use `DstackClientV0`: the newer client makes other keys, and all sealed wallets would be lost.

## Tests
In `server/`: `npm test` takes seconds. `npm run test:all` runs every test one after the other, about a quarter of an hour. One alone: `node test/<name>.ts`. Never two at once, each one starts its own private Solana.
| Test | What it plays |
|---|---|
| `unit`, `rules`, `mind`, `gate` | numbers, the split table, the list of tools, the last check before a signature (`npm test`) |
| `chain`, `fees`, `fresh` | launches and trades on the real programs, fees to the last unit, sizes and limits |
| `truth`, `twice` | sentences that are wrong or right, and what two connections have to agree on (`npm test`) |
| `human` | every side road of a sale, coins from strangers, signs of life |
| `tricks` | tricks found while reading the design again: naming addresses early, dust on the marks, closing accounts, coins that hang |
| `ways` | the four ways up to the AI's first action, the splits, a keeper that starts from nothing |
| `down` | server, page, one or both connections down or lying, a price that jumps |
| `evil` | a mind that hangs, breaks, or calls tools it doesn't have |
| `attack` | attacks on /edit, /entry, /here, /ask and /plan |
| `child` | an AI launches its next coin, also when the keeper stops halfway |
| `app`, `cheat`, `half`, `crowd`, `dirty` | the server for the pages, cheaters, launches that stop, strangers with their own money in a pool, tricks and broken lines |
| `rehearsal` | the two real programs with real settings, a crash and an update (`CADDY=<path>` puts the web server in front) |
| `push` | the practice market, and the coin that waits |
| `sealer`, `hermes` | the keys, and the real Hermes (needs the model running) |

## What you still have to trust
- **Practice keys are not sealed.** Whoever runs this computer can read them. The proof page says so.
- On Phala, later: Intel and Phala, and us until the app contract has no owner and takes no more upgrades. Both in one step.
- The two Solana connections. If they disagree, nothing happens. If both lie in the same way, the keeper is fooled. So they must come from two different companies.
- Whoever runs the keeper can switch it off. Then fees wait in the pool.
- Whoever runs the model can influence what an AI writes and picks, but only from the list.
- We only see the wallet that launched a coin, not other wallets of the same person.
- Raydium can change its programs. That is the same for everybody who trades there.

## Missing before the AI part can run with real money
1. A real address in `SINGULARITY_WALLET` (`server/src/chain/config.ts`). It is a practice address now, and the keeper refuses to start for real money with it.
2. The keeper in the sealed chip, a container without network for Hermes, and giving up the contract. See `deploy/phala/`.
3. Somebody from outside reads the money code. Nobody has done that yet.
4. Final values for the start value of a coin (now 40 SOL), the price of a thought and the number of free thoughts.
