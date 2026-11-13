// The trading rules. Pure functions only: no network, no clock, no storage.
//
// In plain English:
//   - The pot is split into equal parts, one per fund.
//   - A part is invested only while its fund is clearly trending up
//     (price above its 50-day average). Otherwise it waits in cash.
//   - A fund is sold when it stops trending up, or when it has fallen
//     8% below what was paid for it (the loss limit).

export const TREND_DAYS = 50;
export const TREND_BUFFER = 0.01; // must be 1% above/below the average to act
export const LOSS_LIMIT = 0.08; // sell if 8% below the purchase price
export const COOLDOWN_DAYS = 7; // wait a week before rebuying after a loss-limit sale
export const MIN_ORDER = 1; // the brokerage's smallest order, in dollars

export type Position = { qty: number; entryPrice: number };

export type SellReason = "loss_limit" | "trend_down";

export type Action =
  | { type: "sell"; symbol: string; qty: number; reason: SellReason; price: number; average: number | null }
  | { type: "buy"; symbol: string; notional: number; price: number; average: number };

export type DecideInput = {
  symbols: string[];
  closes: Record<string, number[]>; // completed daily closes, oldest first
  prices: Record<string, number>; // latest price per symbol
  positions: Record<string, Position>;
  cash: number;
  cooldownUntil: Record<string, string>; // symbol -> YYYY-MM-DD
  today: string; // YYYY-MM-DD
};

export function average(values: number[]): number {
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/** The 50-day average, or null when there is not enough history. */
export function trendAverage(closes: number[] | undefined): number | null {
  if (!closes || closes.length < TREND_DAYS) return null;
  return average(closes.slice(-TREND_DAYS));
}

export function floorCents(n: number): number {
  return Math.floor(n * 100 + 1e-6) / 100;
}

export function decide(input: DecideInput): Action[] {
  const { symbols, closes, prices, positions, cooldownUntil, today } = input;
  const sells: Action[] = [];
  const buys: Action[] = [];

  let cash = input.cash;
  let equity = cash;
  for (const [symbol, pos] of Object.entries(positions)) {
    equity += pos.qty * (prices[symbol] ?? pos.entryPrice);
  }
  const slot = equity / symbols.length;

  // Sells first, so the money they free up can be reused.
  for (const symbol of symbols) {
    const pos = positions[symbol];
    const price = prices[symbol];
    if (!pos || pos.qty <= 0 || !price) continue;
    const avg = trendAverage(closes[symbol]);

    if (price <= pos.entryPrice * (1 - LOSS_LIMIT)) {
      sells.push({ type: "sell", symbol, qty: pos.qty, reason: "loss_limit", price, average: avg });
      cash += pos.qty * price;
    } else if (avg !== null && price < avg * (1 - TREND_BUFFER)) {
      sells.push({ type: "sell", symbol, qty: pos.qty, reason: "trend_down", price, average: avg });
      cash += pos.qty * price;
    }
  }

  for (const symbol of symbols) {
    const pos = positions[symbol];
    if (pos && pos.qty > 0) continue; // already holding (or just sold) this fund
    const price = prices[symbol];
    const avg = trendAverage(closes[symbol]);
    if (!price || avg === null) continue;
    if (cooldownUntil[symbol] && today < cooldownUntil[symbol]) continue;
    if (price <= avg * (1 + TREND_BUFFER)) continue;

    const notional = floorCents(Math.min(slot, cash));
    if (notional < MIN_ORDER) continue;
    buys.push({ type: "buy", symbol, notional, price, average: avg });
    cash -= notional;
  }

  return [...sells, ...buys];
}
