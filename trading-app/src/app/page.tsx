"use client";

import Link from "next/link";
import { useState } from "react";
import { Chart } from "@/components/Chart";
import { Shell, money, signedMoney, useAppState } from "@/components/shared";

export default function Home() {
  const { state, failed, refresh } = useAppState();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function bot(action: "start" | "pause") {
    setBusy(true);
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/bot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error ?? "Something went wrong. Please try again.");
      else setNotice(data.message);
    } catch {
      setError("Could not reach the app. Check your connection and try again.");
    }
    await refresh();
    setBusy(false);
  }

  if (!state) {
    return (
      <Shell>
        <p className="label">Your practice pot</p>
        {failed ? (
          <>
            <p className="error">Could not load your pot.</p>
            <div className="section">
              <button className="btn secondary" onClick={refresh}>Try again</button>
            </div>
          </>
        ) : (
          <div className="skeleton" />
        )}
      </Shell>
    );
  }

  const hasMoney = state.deposited > 0;
  const up = state.gain >= -0.004;
  const pct = state.deposited > 0 ? (state.gain / state.deposited) * 100 : 0;
  const points = [...state.history.map((h) => h.v), ...(hasMoney ? [state.total] : [])];

  return (
    <Shell>
      <p className="label">Your practice pot</p>
      <h1 className="total">{money(state.total)}</h1>
      {hasMoney ? (
        <p className={`change ${up ? "gain" : "loss"}`}>
          {signedMoney(state.gain)} ({pct >= 0 ? "+" : ""}{pct.toFixed(1)}%) <span>since you started</span>
        </p>
      ) : (
        <p className="change"><span>Pretend money, real stock prices</span></p>
      )}

      <Chart points={points} up={up} />
      {points.length < 3 && (
        <p className="chart-note">Your chart fills in as the bot works, one point per trading day.</p>
      )}

      {!state.configured ? (
        <div className="card">
          <strong>One step left: connect a practice account</strong>
          <p className="hint" style={{ marginTop: 6 }}>
            The bot places its pretend trades through Alpaca, a real brokerage with a free practice mode.
          </p>
          <ol className="steps">
            <li>Create a free account at alpaca.markets and choose Paper Trading.</li>
            <li>Create an API key there. You get two codes: a Key and a Secret.</li>
            <li>Add both codes to this app&apos;s settings (see the README).</li>
          </ol>
        </div>
      ) : !hasMoney ? (
        <Link className="btn" href="/add">Add practice money</Link>
      ) : state.botOn ? (
        <div className="card">
          <div className="status">
            <div className="dot" />
            <div>
              <strong>The bot is on</strong>
              <small>
                It checks the market once every trading day.
                {state.marketOpen === false ? " The market is closed right now." : ""}
              </small>
            </div>
          </div>
          <div className="stack">
            <Link className="btn" href="/add">Add more practice money</Link>
            <button className="btn secondary" disabled={busy} onClick={() => bot("pause")}>
              {busy ? "Pausing…" : "Pause the bot"}
            </button>
          </div>
        </div>
      ) : (
        <div className="stack">
          <button className="btn" disabled={busy} onClick={() => bot("start")}>
            {busy ? "Starting…" : "Start trading"}
          </button>
          <Link className="btn secondary" href="/add">Add more practice money</Link>
        </div>
      )}

      {notice && <p className="notice" role="status">{notice}</p>}
      {error && <p className="error" role="alert">{error}</p>}
      {!state.pricesLive && (
        <p className="error" role="alert">Live prices are unavailable right now, so the total may be slightly out of date.</p>
      )}

      {hasMoney && (
        <section className="section">
          <h2>Where your money is</h2>
          <div className="rows">
            {state.holdings.map((h) => (
              <div className="row" key={h.symbol}>
                <div>
                  <div className="name">{h.name}</div>
                  <div className="sub">{h.blurb}</div>
                </div>
                <div className="right">
                  <div className="name">{money(h.value)}</div>
                  <div className={`sub ${h.gain >= -0.004 ? "gain" : "loss"}`}>{signedMoney(h.gain)}</div>
                </div>
              </div>
            ))}
            <div className="row">
              <div>
                <div className="name">Waiting in cash</div>
                <div className="sub">Not invested right now</div>
              </div>
              <div className="right">
                <div className="name">{money(state.cash)}</div>
              </div>
            </div>
          </div>
        </section>
      )}

      <p className="fine">
        Practice only. No real money is used. In real trading you can lose money, and no bot can promise gains.
      </p>
    </Shell>
  );
}
