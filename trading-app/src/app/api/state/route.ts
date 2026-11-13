import { getClock, getLatestPrices, isConfigured } from "@/lib/alpaca";
import { isSignedIn, unauthorized } from "@/lib/auth";
import { totalValue } from "@/lib/bot";
import { fundFor } from "@/lib/funds";
import { loadState } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  if (!(await isSignedIn())) return unauthorized();

  const state = await loadState();
  const configured = isConfigured();
  const symbols = Object.keys(state.positions);

  let prices: Record<string, number> = {};
  let pricesLive = true;
  let marketOpen: boolean | null = null;
  if (configured) {
    try {
      const [p, clock] = await Promise.all([
        symbols.length ? getLatestPrices(symbols) : Promise.resolve({}),
        getClock(),
      ]);
      prices = p;
      marketOpen = clock.is_open;
    } catch {
      pricesLive = false;
    }
  }

  const total = totalValue(state, prices);
  const holdings = symbols.map((symbol) => {
    const pos = state.positions[symbol];
    const price = prices[symbol] ?? pos.entryPrice;
    const fund = fundFor(symbol);
    return {
      symbol,
      name: fund.name,
      blurb: fund.blurb,
      value: pos.qty * price,
      gain: pos.qty * (price - pos.entryPrice),
    };
  });

  return Response.json({
    configured,
    pricesLive,
    marketOpen,
    botOn: state.botOn,
    total,
    cash: state.cash,
    deposited: state.deposited,
    gain: total - state.deposited,
    holdings,
    history: state.history,
    activity: state.activity,
    lastRunDate: state.lastRunDate,
  });
}
