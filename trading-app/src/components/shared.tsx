"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

export type Holding = { symbol: string; name: string; blurb: string; value: number; gain: number };

export type ActivityItem = {
  id: string;
  at: string;
  kind: string;
  title: string;
  why?: string;
  result?: number;
};

export type AppState = {
  configured: boolean;
  pricesLive: boolean;
  marketOpen: boolean | null;
  botOn: boolean;
  total: number;
  cash: number;
  deposited: number;
  gain: number;
  holdings: Holding[];
  history: { t: string; v: number }[];
  activity: ActivityItem[];
  lastRunDate: string | null;
};

export function money(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function signedMoney(n: number): string {
  return `${n >= 0 ? "+" : "-"}${money(Math.abs(n))}`;
}

/** Loads the app's state and sends you to the passcode screen if needed. */
export function useAppState() {
  const router = useRouter();
  const [state, setState] = useState<AppState | null>(null);
  const [failed, setFailed] = useState(false);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch("/api/state", { cache: "no-store" });
      if (res.status === 401) {
        router.replace("/login");
        return;
      }
      if (!res.ok) throw new Error();
      setState(await res.json());
      setFailed(false);
    } catch {
      setFailed(true);
    }
  }, [router]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  return { state, failed, refresh };
}

export function Shell({ children }: { children: React.ReactNode }) {
  const path = usePathname();
  return (
    <>
      <main className="app">
        <div className="topbar">
          <div className="brand">Sprout</div>
          <div className="pill">Practice mode</div>
        </div>
        {children}
      </main>
      <nav className="nav" aria-label="Main">
        <div>
          <Link href="/" aria-current={path === "/" ? "page" : undefined}>
            Home
          </Link>
          <Link href="/activity" aria-current={path === "/activity" ? "page" : undefined}>
            Activity
          </Link>
        </div>
      </nav>
    </>
  );
}
