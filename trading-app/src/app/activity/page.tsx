"use client";

import { ActivityItem, Shell, signedMoney, useAppState } from "@/components/shared";

function dayLabel(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const yesterday = new Date(Date.now() - 86400000);
  if (d.toDateString() === today.toDateString()) return "Today";
  if (d.toDateString() === yesterday.toDateString()) return "Yesterday";
  return d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });
}

export default function Activity() {
  const { state, failed } = useAppState();

  const groups: { day: string; items: ActivityItem[] }[] = [];
  for (const item of state?.activity ?? []) {
    const day = dayLabel(item.at);
    const last = groups[groups.length - 1];
    if (last && last.day === day) last.items.push(item);
    else groups.push({ day, items: [item] });
  }

  return (
    <Shell>
      <h1 className="page-title">Activity</h1>
      <p className="page-sub">Everything the bot did, and why.</p>

      {failed && <p className="error" role="alert">Could not load your activity. Pull down to refresh.</p>}
      {state && groups.length === 0 && (
        <div className="card">
          <strong>Nothing yet</strong>
          <p className="hint" style={{ marginTop: 4 }}>
            Add practice money and start the bot. Every trade it makes will show up here with a plain-English reason.
          </p>
        </div>
      )}

      {groups.map((g) => (
        <section key={g.day}>
          <h2 className="day">{g.day}</h2>
          <div className="rows">
            {g.items.map((item) => (
              <div className="item" key={item.id}>
                <div className="head">
                  <div className="title">{item.title}</div>
                  <div className="time">
                    {new Date(item.at).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}
                  </div>
                </div>
                {item.why && <div className="why">{item.why}</div>}
                {typeof item.result === "number" && (
                  <div className={`result ${item.result >= -0.004 ? "gain" : "loss"}`}>
                    {item.result >= -0.004 ? "Made" : "Lost"} {signedMoney(item.result).slice(1)} on this one
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      ))}
    </Shell>
  );
}
