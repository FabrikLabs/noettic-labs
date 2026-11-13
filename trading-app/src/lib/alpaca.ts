// Thin client for Alpaca's PRACTICE ("paper") trading API and market data.
// This file refuses to talk to Alpaca's real-money API.

const PAPER_URL = "https://paper-api.alpaca.markets";
const DATA_URL = "https://data.alpaca.markets";

function isLocal(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1";
  } catch {
    return false;
  }
}

/** Local overrides exist only so tests can point at a fake Alpaca. */
function tradingUrl(): string {
  const override = process.env.ALPACA_BASE_URL;
  if (override && isLocal(override)) return override.replace(/\/$/, "");
  return PAPER_URL;
}

function dataUrl(): string {
  const override = process.env.ALPACA_DATA_URL;
  if (override && isLocal(override)) return override.replace(/\/$/, "");
  return DATA_URL;
}

export function isConfigured(): boolean {
  return Boolean(process.env.ALPACA_KEY_ID && process.env.ALPACA_SECRET_KEY);
}

export class AlpacaError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

async function call<T>(base: string, path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(base + path, {
    ...init,
    cache: "no-store",
    headers: {
      "APCA-API-KEY-ID": process.env.ALPACA_KEY_ID ?? "",
      "APCA-API-SECRET-KEY": process.env.ALPACA_SECRET_KEY ?? "",
      "Content-Type": "application/json",
      ...(init?.headers ?? {}),
    },
  });
  const text = await res.text();
  if (!res.ok) {
    let message = text;
    try {
      message = JSON.parse(text).message ?? text;
    } catch {}
    throw new AlpacaError(res.status, `Alpaca ${res.status}: ${message}`);
  }
  return (text ? JSON.parse(text) : null) as T;
}

export type Clock = { is_open: boolean; next_open: string; next_close: string; timestamp: string };

export function getClock(): Promise<Clock> {
  return call<Clock>(tradingUrl(), "/v2/clock");
}

export type Order = {
  id: string;
  symbol: string;
  side: "buy" | "sell";
  status: string;
  filled_qty: string;
  filled_avg_price: string | null;
};

const DONE = new Set(["filled", "canceled", "expired", "rejected", "done_for_day"]);

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export type Fill = { qty: number; price: number };

/**
 * Places a market order and waits for it to finish.
 * Returns what actually traded (qty 0 if nothing did).
 */
export async function marketOrder(
  symbol: string,
  side: "buy" | "sell",
  amount: { notional: number } | { qty: number },
  waitMs = 20000,
): Promise<Fill> {
  const body: Record<string, string> = {
    symbol,
    side,
    type: "market",
    time_in_force: "day",
  };
  if ("notional" in amount) body.notional = amount.notional.toFixed(2);
  else body.qty = String(Math.floor(amount.qty * 1e9) / 1e9);

  let order = await call<Order>(tradingUrl(), "/v2/orders", {
    method: "POST",
    body: JSON.stringify(body),
  });

  const deadline = Date.now() + waitMs;
  while (!DONE.has(order.status) && Date.now() < deadline) {
    await sleep(500);
    order = await call<Order>(tradingUrl(), `/v2/orders/${order.id}`);
  }

  if (!DONE.has(order.status)) {
    // Took too long. Cancel whatever has not traded and keep what has.
    try {
      await call(tradingUrl(), `/v2/orders/${order.id}`, { method: "DELETE" });
    } catch {}
    await sleep(500);
    order = await call<Order>(tradingUrl(), `/v2/orders/${order.id}`);
  }

  const qty = Number(order.filled_qty) || 0;
  const price = Number(order.filled_avg_price) || 0;
  return { qty: price > 0 ? qty : 0, price };
}

type Bar = { t: string; c: number };

/** Completed daily closing prices, oldest first (today's unfinished day is left out). */
export async function getDailyCloses(symbol: string, today: string): Promise<number[]> {
  const start = new Date(Date.now() - 150 * 24 * 3600 * 1000).toISOString().slice(0, 10);
  const bars: Bar[] = [];
  let pageToken: string | null = null;
  do {
    const q = new URLSearchParams({
      timeframe: "1Day",
      start,
      limit: "1000",
      feed: "iex",
      adjustment: "all",
    });
    if (pageToken) q.set("page_token", pageToken);
    const page: { bars: Bar[] | null; next_page_token: string | null } = await call(
      dataUrl(),
      `/v2/stocks/${symbol}/bars?${q}`,
    );
    bars.push(...(page.bars ?? []));
    pageToken = page.next_page_token;
  } while (pageToken);

  return bars.filter((b) => b.t.slice(0, 10) < today).map((b) => b.c);
}

export async function getLatestPrice(symbol: string): Promise<number> {
  const res = await call<{ trade: { p: number } }>(
    dataUrl(),
    `/v2/stocks/${symbol}/trades/latest?feed=iex`,
  );
  return res.trade.p;
}

export async function getLatestPrices(symbols: string[]): Promise<Record<string, number>> {
  const entries = await Promise.all(
    symbols.map(async (s) => [s, await getLatestPrice(s)] as const),
  );
  return Object.fromEntries(entries);
}
