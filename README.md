# Event Contract Arbitrage Bot

Scans **Kalshi, Polymarket, PredictIt, Manifold, and Metaculus** for price
discrepancies on the same underlying event, then buys the underpriced side
and sells (or holds) the overpriced side for (maybe) riskless profit.

---

## How the arb works

For a binary event (YES/NO), if two markets price the same event differently:

```
Market A: YES = ¢42  →  buy YES here
Market B: YES = ¢61  →  buy NO here (cost = ¢39)

Combined cost: ¢42 + ¢39 = ¢81
Guaranteed payout: ¢100  (one side always wins)
Gross profit: ¢19 per $1 risked  (19%)
After 2% fees: ≈¢17  →  17% riskless edge
```

---

## Quick start

```bash
git clone <this repo>
cd arb-bot
npm install
cp .env.example .env
# Edit .env and add your API keys
node src/bot.js          # scan once
node src/bot.js --watch  # scan continuously
```

---

## Setup by market

### Kalshi
1. Create account at [kalshi.com](https://kalshi.com)
2. Go to Account → API Keys → Generate Key
3. Download your RSA private key `.pem` file
4. Set `KALSHI_KEY_ID` and `KALSHI_PRIVATE_KEY_PATH` in `.env`
5. Fund your account with USD

**Fees:** ~2% per trade  
**Execution:** ✅ Full API (limit & market orders)

---

### Polymarket
1. Create account at [polymarket.com](https://polymarket.com)
2. Connect a web3 wallet (Metamask, etc.) on Polygon network
3. Fund with USDC on Polygon
4. Set `POLYMARKET_PRIVATE_KEY` (EVM private key) and `POLYMARKET_PROXY_ADDRESS`
5. Install the CLOB client: `npm install @polymarket/clob-client ethers`

**Fees:** ~2% per trade  
**Execution:** ⚠️ Requires additional setup (see `src/fetchers/polymarket.js`)

---

### PredictIt
- No API key needed for reading prices
- **No automated trading API** — use prices as signals only, execute manually
- **Note:** 10% fee on profits + 5% on withdrawals makes true arb rare

---

### Manifold Markets
1. Go to [manifold.markets/profile](https://manifold.markets/profile)
2. Find "API key" in the API section
3. Set `MANIFOLD_API_KEY` in `.env`

**Note:** Manifold is **play-money only** (Mana, not USD). Useful as a
calibration signal — if Manifold is far from Kalshi, one of them is likely
mispriced. You can still arb Manifold vs itself but can't cash out.

---

### Metaculus
- No API key needed
- **Not a trading market** — used as a "ground truth" signal
- If Metaculus community says 60% but Kalshi has YES at ¢35, that's a potential directional trade (not riskless arb)

---

## Configuration

Key settings in `.env`:

| Variable | Default | Description |
|----------|---------|-------------|
| `MIN_EDGE_PCT` | 3.0 | Minimum % edge after fees to surface an opportunity |
| `MAX_STAKE_USD` | 500 | Max $ per leg |
| `NICHE_VOL_MAX` | 10000 | Max avg volume ($) to flag as "niche" |
| `SCAN_INTERVAL_SECS` | 60 | Rescan interval in watch mode |
| `DRY_RUN` | true | `false` to enable real trade execution |

---

## Matching algorithm

Events are matched across markets using **token-based Jaccard similarity** with
boosts for matching numbers, years, and percentages (high-signal tokens).

Similarity threshold: **0.38** (configurable in `src/config.js`).

The matcher intentionally penalizes cases where two events have the same
words but *different numbers* (e.g., "GDP > 3%" vs "GDP > 5%") — those are
different events.

---

## Real-world execution risks

1. **Slippage on thin books** — niche markets often have wide bid-ask spreads.
   Always check orderbook depth before sizing. The prices fetched are best
   bid/ask, not guaranteed fill prices.

2. **Settlement timing** — markets on different platforms may resolve at
   different times or use different resolution criteria. Read resolution rules.

3. **Counterparty & platform risk** — you hold USDC/USD on each platform.
   Diversify and don't keep more there than you're comfortable losing.

4. **Simultaneous execution** — if one leg fills and the other doesn't,
   you're exposed. The bot places both legs concurrently but can't guarantee
   simultaneous fill.

5. **PredictIt withdrawal fees** — the 5% withdrawal fee means you need
   edges > 5% just to break even after a round trip. Factor this in.

---

## Project structure

```
arb-bot/
├── .env.example
├── package.json
├── README.md
└── src/
    ├── bot.js           Main entry point
    ├── config.js        Centralized configuration
    ├── logger.js        Colored terminal logging
    ├── matcher.js       Cross-market event matching
    ├── detector.js      Arbitrage detection & ranking
    ├── executor.js      Trade execution router
    └── fetchers/
        ├── kalshi.js
        ├── polymarket.js
        ├── predictit.js
        ├── manifold.js
        └── metaculus.js
```

---

## Disclaimer

This software is for educational and research purposes. Prediction market
trading involves financial risk. Always verify opportunities manually before
enabling live execution. The authors are not responsible for trading losses.
