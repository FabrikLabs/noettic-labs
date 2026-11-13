// The small set of broad funds the bot is allowed to trade.
// Each one holds hundreds of companies, so no single company can sink it.

export type Fund = {
  symbol: string;
  name: string; // plain-English name shown to beginners
  blurb: string;
};

export const FUNDS: Fund[] = [
  { symbol: "SPY", name: "Big US companies", blurb: "The 500 biggest companies in the US" },
  { symbol: "QQQ", name: "Big tech companies", blurb: "100 large, mostly technology companies" },
  { symbol: "IWM", name: "Smaller US companies", blurb: "2,000 smaller US companies" },
  { symbol: "VEA", name: "Companies outside the US", blurb: "Large companies in Europe, Japan and more" },
  { symbol: "VWO", name: "Fast-growing countries", blurb: "Companies in countries like India and Brazil" },
];

export function fundFor(symbol: string): Fund {
  return (
    FUNDS.find((f) => f.symbol === symbol) ?? { symbol, name: symbol, blurb: "" }
  );
}
