# DEADPOOL: the graveyard of failed Solana tokens

Crypto dashboards show the tokens that survived. DEADPOOL shows the ones that didn't.

It is a walkable 3D graveyard. Every headstone is a Solana token that really died, found and measured from CoinGecko onchain data. Click a grave to play a **Death Replay** of its final days. Then hold a **séance**: paste a token you're thinking of buying, and DEADPOOL lays its recent chart over the final days of every token buried here and tells you which deaths it most resembles.

It does not predict pumps. It teaches you what dying looks like.

![Graveyard](docs/graveyard.png)
![Death Replay](docs/replay.png)
![Séance](docs/seance.png)

## Run it

Needs Node 20 or newer. No npm dependencies.

```bash
cp .env.example .env        # then put your CoinGecko API key in .env
npm start                   # http://localhost:8787
```

The repo ships a harvested snapshot (`data/`), so the graveyard and every Death Replay work even without a key. Séances and wallet scans call CoinGecko live and need the key.

To dig a fresh graveyard from today's data (about 2 minutes on an Analyst key):

```bash
npm run harvest
```

Tests: `npm test`.

## What you can do

- **Walk the graveyard.** WASD or arrow keys walk, Q/E turn, Shift runs, H returns to the gate; drag to look and scroll to zoom. Graves are grouped into four districts by cause of death. Headstone height is the token's best trading day. Rug pulls are cracked slabs with an ember in the break; whale-choked tokens are obelisks; ghost pools are crosses with a wisp; slow bleeds are sinking headstones. Fresh graves (died in the last 45 days) have bare dirt.
- **Death Replay.** Price (log), volume and holder count play forward to the moment of death. A candle on the grave burns with daily volume and goes out at the time of death, when the ghost rises. Switch between the final days, hourly candles around death, and the whole life. Key moments (ATH, peak volume day, first halving, biggest crash, holder exodus, time of death) light up as the playhead passes.
- **Séance.** Paste any Solana mint. You get a 0 to 100 resemblance score, warning signs with their numbers, the five closest deaths, and an overlay of its chart on the closest one. A plot is reserved for it outside the gate, joined by ghost-light to the graves it resembles.
- **Your plots.** Connect Phantom (or paste any address, read-only). DEADPOOL reads the wallet's SPL tokens onchain and holds a séance for each.
- **Watchlist and alerts.** Watch any token. While DEADPOOL is open it re-checks every 10 minutes and alerts (in-page and browser notification) when a token crosses into "grave danger".
- **Registry.** A sortable, searchable table of every grave, for when you want the database and not the scenery.

## How CoinGecko API is used

All market data comes from the CoinGecko onchain API (`/api/v3/onchain`, network `solana`). The key stays on the server (`server.js` proxies every call; `lib/cg.js` throttles under the plan's rate limit and caches to disk).

| Endpoint | Used for |
| --- | --- |
| `GET /pools/megafilter` | Finding candidate dead pools: low reserve, low 24h volume, older than 14 days, across PumpSwap, Raydium, Raydium CPMM, Meteora and Orca |
| `GET /networks/solana/pools/{pool}/ohlcv/day` (paged with `before_timestamp`) | Full daily life of each pool: peak volume, ATH, drawdown, time of death, crash detection, Death Replay |
| `GET /networks/solana/pools/{pool}/ohlcv/hour` | Hourly replay around the time of death; 4-hour candles for young tokens in a séance |
| `GET /networks/solana/tokens/{mint}/pools` | Confirming a token is dead everywhere, not just in one pool; picking a living token's main pool |
| `GET /networks/solana/tokens/{mint}/info` | Name, symbol, image, holder count, mint and freeze authority |
| `GET /networks/solana/tokens/{mint}/holders_chart?days=max` | Holder count over time (replay and holder-loss signal) |
| `GET /networks/solana/tokens/{mint}/top_holders` | Top-10 concentration, **excluding wallets CoinGecko labels `LP`** |
| `GET /networks/solana/pools/{pool}` (via token pools) | Live price, reserve, FDV, 24h volume, buys and sells |

Data is attributed as "Data: CoinGecko API" in the footer and in every panel that shows it.

## How Solana is used

- **Wallet connection.** Phantom (`window.phantom.solana`) connects in the browser. DEADPOOL only reads the public key; it never asks you to sign anything.
- **Onchain holdings.** The server calls Solana JSON-RPC `getTokenAccountsByOwner` for both the Token program and Token-2022 and scans every non-zero SPL balance. Set `SOLANA_RPC_URL` to use your own RPC.
- **Per-wallet watchlists** are stored in the browser keyed by the connected public key.
- Every grave links to its mint on Solscan and its pool on GeckoTerminal.

## How death is measured

The numbers are meant to be checkable. Everything below is in `lib/death.js` and covered by `test/death.test.js`.

- **A token is dead** when its best daily volume was at least $25K, its price is 90%+ below its all-time high close, it has been dead for 7+ days, and across all of its pools today there is under $50K of liquidity and under $5K of 24h volume.
- **Time of death** is the first day of the final run, after peak volume, in which daily volume never again reached 1% of the peak. If trading stopped entirely, it is the day after the last candle.
- **Cause of death**, in order:
  1. *Sudden Collapse*: the close fell 75%+ within two days between the ATH and death. This is the signature of a liquidity pull or coordinated dump; DEADPOOL says "consistent with", not "proven".
  2. *Choked by Whales*: the top 10 non-LP wallets hold 50%+ of supply.
  3. *Ghost Pool*: under $250 traded in the last 30 days, or no candles at all for 30 days.
  4. *Slow Bleed*: everything else; volume drained away over time.
- **Liquidity history.** CoinGecko reports each pool's current reserve, not its history. DEADPOOL shows today's liquidity and does **not** draw a liquidity curve it cannot verify. Volume is used as the measurable proxy for "tradeable".
- **Top-10 concentration excludes LP accounts.** A dead token's pool often holds 90% of supply because everyone sold into it. Counting that as a whale would be wrong.

### Resemblance score

For each grave, DEADPOOL stores a fingerprint of the 30 daily candles before its death. A living token gets the same fingerprint from its last 30 candles (daily, or 4-hour if it is under 20 days old):

- the price and volume shape, each scaled to its own high and resampled to 24 points;
- drawdown from the all-time high, and recent volume against its best period;
- how much is still trading: log of recent volume per candle ($100 = 0, $1M = 1);
- drawdown and volume decay inside the window, holder loss, and top-10 non-LP concentration.

Distance is 20% price-shape RMSE, 10% volume-shape RMSE and 70% weighted feature difference. The score is `100 × (1 − distance / 0.25)`, clamped to 0 to 100. The weights were calibrated so that dead tokens' final days match each other (leave-one-out median about 66) while liquid tokens score low (JUP 0, JLP 0, WIF 16, BONK 17, PYTH 28 when calibrated). 65 or more is "grave danger"; 45 to 64 is "fading".

This describes resemblance to past failures. It is not a prediction and not financial advice.

## Project layout

```
server.js            HTTP server: static files + /api/graveyard, /api/replay/:pool, /api/compare/:mint, /api/scan/:wallet
lib/cg.js            CoinGecko client (throttle, retry, disk cache)
lib/death.js         Life analysis, cause of death, fingerprints, resemblance, replay events
scripts/harvest.js   Builds data/graveyard.json and data/replays/*.json
public/scene.js      Three.js graveyard
public/ui.js         Panels, Death Replay chart, séance, wallet, registry
```

## Built for the hackathon

DEADPOOL is a new project, built from scratch during the hackathon (December 2026).
