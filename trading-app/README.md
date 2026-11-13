# Sprout (working title)

A practice trading bot for absolute beginners. You add pretend money, tap
**Start trading**, and a bot trades it against real stock prices. Every trade
is explained in plain English. No real money is involved.

It is a phone-sized web app. Open it in Safari and use Share → Add to Home
Screen to make it look and feel like an app.

## What the bot does

Once every trading day it checks five broad funds (each holds hundreds of
companies). The pot is split into five equal parts, one per fund.

- **Buys** a fund when its price is clearly above its 50-day average (it has been trending up).
- **Sells** when the price falls below that average, or 8% below what was paid (the loss limit).
- Money that is not invested waits in cash.

This is slow trend following, not day trading. It can lose money, and it does
not promise gains. The rules live in `src/lib/strategy.ts`.

## Setting it up

1. Create a free account at [alpaca.markets](https://alpaca.markets) and switch to **Paper Trading**.
2. Generate an API key there. You get a Key and a Secret.
3. Copy `.env.example` to `.env.local` and paste both in.
4. Run:

   ```
   npm install
   npm run dev
   ```

5. Open http://localhost:3000.

The app only ever talks to Alpaca's practice system (`paper-api.alpaca.markets`).
Real-money trading is not possible with this code.

## Settings

| Name | What it is |
| --- | --- |
| `ALPACA_KEY_ID`, `ALPACA_SECRET_KEY` | Keys from your Alpaca practice account |
| `APP_PASSCODE` | Optional passcode to open the app |
| `CRON_SECRET` | Required when hosted; protects the daily check |
| `DATA_DIR` | Where the pot is saved (default `./.data`) |

## The daily check

`GET /api/cron` runs the bot once. `vercel.json` schedules it for 15:00 UTC on
weekdays, shortly after the US market opens. It does nothing if the market is
closed, the bot is paused, or it already ran that day.

## Where the pot is saved

On your own computer it is a file (`.data/state.json`). On Vercel it is a
private Vercel Blob store, used automatically when `BLOB_READ_WRITE_TOKEN` is
set (Vercel adds this when a Blob store is connected to the project).

## Testing

```
npm test                 # the trading rules
npm run mock:alpaca      # a stand-in brokerage with made-up prices
```

To try the whole app without an Alpaca account, run the stand-in and start the
app with `ALPACA_KEY_ID=test ALPACA_SECRET_KEY=test
ALPACA_BASE_URL=http://localhost:4010 ALPACA_DATA_URL=http://localhost:4010`.
