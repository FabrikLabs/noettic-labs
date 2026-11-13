"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

export default function Login() {
  const router = useRouter();
  const [passcode, setPasscode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ passcode }),
      });
      if (res.ok) return router.replace("/");
      const data = await res.json();
      setError(data.error ?? "That passcode is not right. Try again.");
    } catch {
      setError("Could not reach the app. Check your connection and try again.");
    }
    setBusy(false);
  }

  return (
    <main className="app" style={{ paddingTop: 96 }}>
      <h1 className="page-title">Sprout</h1>
      <p className="page-sub">Enter your passcode to open your practice pot.</p>
      <form onSubmit={submit}>
        <input
          className="field"
          type="password"
          aria-label="Passcode"
          placeholder="Passcode"
          autoComplete="current-password"
          value={passcode}
          onChange={(e) => setPasscode(e.target.value)}
        />
        <button className="btn" disabled={busy || !passcode}>{busy ? "Checking…" : "Open"}</button>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
    </main>
  );
}
