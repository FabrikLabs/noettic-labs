// Where the app remembers the practice pot: how much was added, what the bot
// holds, and what it has done. Everything lives in one small JSON document.

import { get, put } from "@vercel/blob";
import { promises as fs } from "fs";
import path from "path";
import type { Position } from "./strategy";

export type ActivityKind = "deposit" | "buy" | "sell" | "check" | "bot_on" | "bot_off" | "problem";

export type Activity = {
  id: string;
  at: string; // ISO time
  kind: ActivityKind;
  title: string;
  why?: string;
  symbol?: string;
  amount?: number; // dollars involved
  result?: number; // gain (+) or loss (-) on a sale, in dollars
};

export type State = {
  version: 1;
  cash: number; // practice dollars not invested
  deposited: number; // total practice dollars ever added
  botOn: boolean;
  positions: Record<string, Position>;
  cooldownUntil: Record<string, string>;
  lastRunDate: string | null; // YYYY-MM-DD (New York) of the last daily check
  history: { t: string; v: number }[]; // total value over time
  activity: Activity[]; // newest first
};

export function emptyState(): State {
  return {
    version: 1,
    cash: 0,
    deposited: 0,
    botOn: false,
    positions: {},
    cooldownUntil: {},
    lastRunDate: null,
    history: [],
    activity: [],
  };
}

function file(): string {
  const dir = process.env.DATA_DIR || path.join(process.cwd(), ".data");
  return path.join(dir, "state.json");
}

// When hosted on Vercel there is no permanent disk, so the document is kept
// in a private Vercel Blob store instead. Vercel sets this token automatically.
const BLOB_PATH = "sprout/state.json";

function useBlob(): boolean {
  return Boolean(process.env.BLOB_READ_WRITE_TOKEN);
}

export async function loadState(): Promise<State> {
  if (useBlob()) {
    const result = await get(BLOB_PATH, { access: "private", useCache: false });
    if (!result || result.statusCode !== 200) return emptyState();
    return { ...emptyState(), ...JSON.parse(await new Response(result.stream).text()) };
  }
  try {
    return { ...emptyState(), ...JSON.parse(await fs.readFile(file(), "utf8")) };
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return emptyState();
    throw err;
  }
}

export async function saveState(state: State): Promise<void> {
  if (useBlob()) {
    await put(BLOB_PATH, JSON.stringify(state), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
    });
    return;
  }
  const target = file();
  await fs.mkdir(path.dirname(target), { recursive: true });
  const tmp = `${target}.${process.pid}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(state, null, 2));
  await fs.rename(tmp, target);
}

// One change at a time, so a daily check and a button press cannot overwrite each other.
let queue: Promise<unknown> = Promise.resolve();

export function withState<T>(fn: (state: State) => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const state = await loadState();
    const result = await fn(state);
    await saveState(state);
    return result;
  });
  queue = run.catch(() => {});
  return run;
}

export function addActivity(state: State, entry: Omit<Activity, "id" | "at">): void {
  state.activity.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    at: new Date().toISOString(),
    ...entry,
  });
  state.activity = state.activity.slice(0, 500);
}

export function addHistoryPoint(state: State, value: number): void {
  state.history.push({ t: new Date().toISOString(), v: Math.round(value * 100) / 100 });
  state.history = state.history.slice(-2000);
}
