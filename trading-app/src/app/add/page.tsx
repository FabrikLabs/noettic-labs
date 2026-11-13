"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { MIN_DEPOSIT } from "@/lib/limits";

const QUICK = [10, 50, 100, 500];

export default function Add() {
  const router = useRouter();
  const [amount, setAmount] = useState("10");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const value = Number(amount);
  const valid = Number.isFinite(value) && value >= MIN_DEPOSIT;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!valid) {
      setError(`Add at least $${MIN_DEPOSIT}.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/deposit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ amount: value }),
      });
      if (res.status === 401) return router.replace("/login");
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Something went wrong. Please try again.");
        setBusy(false);
        return;
      }
      router.push("/");
    } catch {
      setError("Could not reach the app. Check your connection and try again.");
      setBusy(false);
    }
  }

  return (
    <main className="app" style={{ paddingBottom: 40 }}>
      <Link className="back" href="/">← Back</Link>
      <h1 className="page-title">Add practice money</h1>
      <p className="page-sub">This is pretend money. Nothing leaves your bank account.</p>

      <form onSubmit={submit}>
        <label className="amount">
          <span aria-hidden="true">$</span>
          <input
            aria-label="Amount in dollars"
            inputMode="decimal"
            value={amount}
            onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, "").slice(0, 8))}
            style={{ width: `${Math.max(amount.length, 1) + 0.3}ch` }}
          />
        </label>

        <div className="chips">
          {QUICK.map((q) => (
            <button type="button" key={q} className="chip" aria-pressed={value === q} onClick={() => setAmount(String(q))}>
              ${q}
            </button>
          ))}
        </div>

        <button className="btn" disabled={busy}>
          {busy ? "Adding…" : valid ? `Add $${value.toLocaleString("en-US")}` : "Add practice money"}
        </button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </main>
  );
}
