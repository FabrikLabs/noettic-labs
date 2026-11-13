// The bot's daily check: look at the market, apply the rules in strategy.ts,
// place practice orders, and write down what happened in plain English.

import { getClock, getDailyCloses, getLatestPrices, isConfigured, marketOrder } from "./alpaca";
import { FUNDS, fundFor } from "./funds";
import { COOLDOWN_DAYS, LOSS_LIMIT, decide, floorCents } from "./strategy";
import { State, addActivity, addHistoryPoint, withState } from "./store";

export function usd(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Today's date in New York, where the US stock market lives. */
export function marketDate(now = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York" }).format(now);
}

function addDays(date: string, days: number): string {
  const d = new Date(`${date}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function totalValue(state: State, prices: Record<string, number>): number {
  let total = state.cash;
  for (const [symbol, pos] of Object.entries(state.positions)) {
    total += pos.qty * (prices[symbol] ?? pos.entryPrice);
  }
  return total;
}

export type RunResult = {
  status: "ran" | "closed" | "already" | "off" | "empty" | "not_configured";
  message: string;
};

export function runBot(opts: { manual?: boolean } = {}): Promise<RunResult> {
  return withState(async (state) => runOnState(state, opts));
}

export async function runOnState(state: State, opts: { manual?: boolean }): Promise<RunResult> {
  if (!isConfigured()) {
    return { status: "not_configured", message: "The practice brokerage account is not connected yet." };
  }
  if (!state.botOn) return { status: "off", message: "The bot is paused." };

  const hasMoney = state.cash > 0 || Object.keys(state.positions).length > 0;
  if (!hasMoney) return { status: "empty", message: "Add practice money first." };

  const today = marketDate();
  if (state.lastRunDate === today) {
    return { status: "already", message: "The bot already checked the market today. It will check again on the next trading day." };
  }

  const clock = await getClock();
  if (!clock.is_open) {
    const when = new Date(clock.next_open).toLocaleString("en-US", {
      weekday: "long",
      hour: "numeric",
      minute: "2-digit",
      timeZone: "America/New_York",
    });
    return {
      status: "closed",
      message: `The stock market is closed right now. The bot will make its first check after it opens (${when}, New York time).`,
    };
  }

  const symbols = FUNDS.map((f) => f.symbol);
  const prices = await getLatestPrices(symbols);
  const closes: Record<string, number[]> = {};
  await Promise.all(
    symbols.map(async (s) => {
      closes[s] = await getDailyCloses(s, today);
    }),
  );

  const actions = decide({
    symbols,
    closes,
    prices,
    positions: state.positions,
    cash: state.cash,
    cooldownUntil: state.cooldownUntil,
    today,
  });

  let trades = 0;
  for (const action of actions) {
    const fund = fundFor(action.symbol);
    try {
      if (action.type === "sell") {
        const pos = state.positions[action.symbol];
        const fill = await marketOrder(action.symbol, "sell", { qty: action.qty });
        if (fill.qty <= 0) throw new Error("the order did not go through");

        const proceeds = fill.qty * fill.price;
        const result = (fill.price - pos.entryPrice) * fill.qty;
        state.cash += proceeds;
        const left = pos.qty - fill.qty;
        if (left > 1e-9) state.positions[action.symbol] = { ...pos, qty: left };
        else delete state.positions[action.symbol];

        let why: string;
        if (action.reason === "loss_limit") {
          state.cooldownUntil[action.symbol] = addDays(today, COOLDOWN_DAYS);
          why = `${action.symbol} fell more than ${Math.round(LOSS_LIMIT * 100)}% below the price the bot paid (${usd(pos.entryPrice)} a share, now ${usd(fill.price)}). Selling keeps the loss small. The bot will wait a week before considering this fund again.`;
        } else {
          why = `${action.symbol} dropped to ${usd(fill.price)} a share, below its 50-day average of ${usd(action.average ?? 0)}. It is no longer trending up, so the bot moved this money back to cash.`;
        }
        addActivity(state, {
          kind: "sell",
          symbol: action.symbol,
          title: `Sold ${fund.name} for ${usd(proceeds)}`,
          why,
          amount: proceeds,
          result,
        });
        trades++;
      } else {
        const notional = Math.min(action.notional, floorCents(state.cash));
        if (notional < 1) continue;
        const fill = await marketOrder(action.symbol, "buy", { notional });
        if (fill.qty <= 0) throw new Error("the order did not go through");

        const cost = fill.qty * fill.price;
        state.cash = Math.max(0, state.cash - cost);
        const prev = state.positions[action.symbol];
        const qty = (prev?.qty ?? 0) + fill.qty;
        const entryPrice = prev ? (prev.qty * prev.entryPrice + cost) / qty : fill.price;
        state.positions[action.symbol] = { qty, entryPrice };

        addActivity(state, {
          kind: "buy",
          symbol: action.symbol,
          title: `Bought ${usd(cost)} of ${fund.name}`,
          why: `${action.symbol} (${fund.blurb.charAt(0).toLowerCase() + fund.blurb.slice(1)}) is at ${usd(fill.price)} a share, above its 50-day average of ${usd(action.average)}. That means it has been trending up.`,
          amount: cost,
        });
        trades++;
      }
    } catch (err) {
      addActivity(state, {
        kind: "problem",
        symbol: action.symbol,
        title: `Could not ${action.type} ${fund.name}`,
        why: `The practice brokerage did not complete the order (${(err as Error).message}). Nothing was lost. The bot will try again on the next trading day.`,
      });
    }
  }

  if (actions.length === 0) {
    const held = Object.keys(state.positions).length;
    addActivity(state, {
      kind: "check",
      title: "Checked the market: no changes needed",
      why:
        held > 0
          ? `The ${held === 1 ? "fund" : `${held} funds`} you hold ${held === 1 ? "is" : "are"} still trending up, and nothing new qualifies to buy.`
          : "None of the funds is trending up right now, so your money is waiting safely in cash.",
    });
  }

  state.lastRunDate = today;
  addHistoryPoint(state, totalValue(state, prices));

  return {
    status: "ran",
    message:
      trades > 0
        ? `Done. The bot made ${trades} ${trades === 1 ? "trade" : "trades"} today. See Activity for the reasons.`
        : "The bot checked the market and decided not to change anything today.",
  };
}
