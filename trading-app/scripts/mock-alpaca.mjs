// A tiny stand-in for Alpaca, used only for local testing. It serves made-up
// prices and "fills" every order instantly. Run: npm run mock:alpaca
import http from "http";

const PORT = Number(process.env.MOCK_PORT || 4010);

// Today's price and the level the last 60 days sat at.
const MARKET = {
  SPY: { price: 512.3, past: 495 }, // trending up
  QQQ: { price: 441.1, past: 425 }, // trending up
  IWM: { price: 196.4, past: 204 }, // trending down
  VEA: { price: 52.8, past: 51.1 }, // trending up
  VWO: { price: 44.0, past: 44.0 }, // flat
};
if (process.env.MOCK_PRICES) Object.assign(MARKET, JSON.parse(process.env.MOCK_PRICES));

const orders = new Map();
let nextId = 1;

function send(res, status, body) {
  res.writeHead(status, { "Content-Type": "application/json" });
  res.end(JSON.stringify(body));
}

http
  .createServer((req, res) => {
    const url = new URL(req.url, `http://localhost:${PORT}`);
    const parts = url.pathname.split("/").filter(Boolean);

    if (!req.headers["apca-api-key-id"]) return send(res, 401, { message: "unauthorized" });

    if (url.pathname === "/v2/clock") {
      return send(res, 200, {
        is_open: process.env.MOCK_CLOSED !== "1",
        next_open: new Date(Date.now() + 3600e3).toISOString(),
        next_close: new Date(Date.now() + 7200e3).toISOString(),
        timestamp: new Date().toISOString(),
      });
    }

    if (parts[1] === "stocks" && parts[3] === "bars") {
      const m = MARKET[parts[2]];
      if (!m) return send(res, 200, { bars: [], symbol: parts[2], next_page_token: null });
      const bars = [];
      for (let i = 60; i >= 1; i--) {
        const t = new Date(Date.now() - i * 86400e3).toISOString().slice(0, 10) + "T04:00:00Z";
        bars.push({ t, o: m.past, h: m.past, l: m.past, c: m.past, v: 1000 });
      }
      return send(res, 200, { bars, symbol: parts[2], next_page_token: null });
    }

    if (parts[1] === "stocks" && parts[3] === "trades" && parts[4] === "latest") {
      const m = MARKET[parts[2]];
      if (!m) return send(res, 404, { message: "unknown symbol" });
      return send(res, 200, { symbol: parts[2], trade: { p: m.price, t: new Date().toISOString() } });
    }

    if (url.pathname === "/v2/orders" && req.method === "POST") {
      let raw = "";
      req.on("data", (c) => (raw += c));
      req.on("end", () => {
        const body = JSON.parse(raw);
        const m = MARKET[body.symbol];
        if (!m) return send(res, 422, { message: "unknown symbol" });
        if (body.notional && body.qty) return send(res, 400, { message: "qty and notional are exclusive" });
        const qty = body.qty ? Number(body.qty) : Number(body.notional) / m.price;
        const order = {
          id: `mock-${nextId++}`,
          symbol: body.symbol,
          side: body.side,
          status: "accepted",
          filled_qty: "0",
          filled_avg_price: null,
          _final: { status: "filled", filled_qty: qty.toFixed(9), filled_avg_price: String(m.price) },
        };
        orders.set(order.id, order);
        console.log(`order ${order.id}: ${body.side} ${body.symbol} ${body.notional ? "$" + body.notional : body.qty + " sh"}`);
        const { _final, ...pub } = order;
        send(res, 200, pub);
      });
      return;
    }

    if (parts[1] === "orders" && parts[2]) {
      const order = orders.get(parts[2]);
      if (!order) return send(res, 404, { message: "order not found" });
      Object.assign(order, order._final); // fills on the first status check
      const { _final, ...pub } = order;
      return send(res, 200, pub);
    }

    send(res, 404, { message: "not found" });
  })
  .listen(PORT, () => console.log(`Mock Alpaca listening on http://localhost:${PORT}`));
