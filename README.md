# Singularity

![A hand of light and a hand of marble, almost touching](docs/banner.webp)

A coin launchpad on Solana.

[Website](https://tradesingularity.com) · [X](https://x.com/SingularityGate) · [$SNGL on Solscan](https://solscan.io/token/3eQRA8aSJSUSpAi3ERT1DpaUpbzGqmoXLReDbBPgtxsv)

You launch a coin, and it gets a real pool at Raydium (CLMM) from the first second. The whole supply goes into that pool and is locked there for good.

## What works today
- Launch a coin. Its pool is paired with $SNGL (`3eQRA8aSJSUSpAi3ERT1DpaUpbzGqmoXLReDbBPgtxsv`). The first coins are paired with SOL.
- People pay and get SOL. One transaction goes from SOL to $SNGL to the coin, or back.
- A page with all coins, and a page with a chart for each coin.
- Buy and sell with a Solana wallet.
- Collect. The wallet that launched a coin gets the fees of its pool, in $SNGL, with a button on the coin's page.

The code for this is in `server/src/open` and `server/src/chain`. It runs inside the website, through `src/app/api`. Your wallet signs every transaction itself. The site never asks for a private key or a seed phrase.

## What is in development and not running
The plan is that an AI can take over a coin and run its treasury. **None of this runs today.** Coins launched now have no AI and stay with the person who launched them.
- The keeper (`server/src/keeper`): the program that would hold the keys and split the fees.
- The sealed machine at Phala (`deploy/phala`): where the keeper would run. It has never run there.
- The mind (`mind`): Hermes Agent, an open source AI by Nous Research. It is not part of this repo.
- The merger program (`program`): an early Solana program. It is not deployed and nothing uses it.

The plan is in `docs/TAKEOVER.md`. How it is built is in `docs/TECH.md`.

## Run it on your computer
It is made and tested with Node.js 26.

```bash
npm ci
npm --prefix server ci
```

**With fake money.** This starts a private copy of Solana, a practice market with made up coins, and the site on http://localhost:4720. It needs [surfpool](https://github.com/txtx/surfpool). This practice market also plays the AI part, so it shows more than the real site does.

```bash
npm run build:live
npm run practice
```

**With the real network.** Copy `.env.example` to `.env.local` and fill it in. Launches and trades then use real money.

```bash
npm run dev
```

## Tests
```bash
npm run types
npm test
```

`npm test` takes a few seconds and needs no network. The bigger tests run launches, trades and fees against the real Raydium programs on a private copy of Solana, with fake money. They need surfpool.

```bash
cd server
node test/open.ts
npm run test:all
```

`test/open.ts` plays what is live today. `test:all` runs everything one after the other.

## Please know
- Nobody outside the project has audited this code. It can have mistakes, and you can lose money.
- Coins can go to zero. Nothing here is financial advice.
- Singularity is not affiliated with Raydium, Solana, Phala or Nous Research, and none of them endorses it.
- The font is Mona Sans, under the SIL Open Font License. The text is in `public/fonts/LICENSE.txt`.
