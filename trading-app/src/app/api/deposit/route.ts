import { isSignedIn, unauthorized } from "@/lib/auth";
import { usd } from "@/lib/bot";
import { MAX_TOTAL, MIN_DEPOSIT } from "@/lib/limits";
import { addActivity, addHistoryPoint, withState } from "@/lib/store";


export async function POST(req: Request) {
  if (!(await isSignedIn())) return unauthorized();

  const body = await req.json().catch(() => ({}));
  const amount = Math.round(Number(body.amount) * 100) / 100;
  if (!Number.isFinite(amount) || amount < MIN_DEPOSIT) {
    return Response.json({ error: `Add at least ${usd(MIN_DEPOSIT)}.` }, { status: 400 });
  }

  return withState(async (state) => {
    if (state.deposited + amount > MAX_TOTAL) {
      return Response.json(
        { error: `Practice mode is limited to ${usd(MAX_TOTAL)} in total.` },
        { status: 400 },
      );
    }
    state.cash += amount;
    state.deposited += amount;
    addActivity(state, {
      kind: "deposit",
      title: `You added ${usd(amount)} of practice money`,
      why: "This is pretend money. Nothing left your bank account.",
      amount,
    });
    // Rough total: holdings at the price paid. The home screen shows the live value.
    let total = state.cash;
    for (const pos of Object.values(state.positions)) total += pos.qty * pos.entryPrice;
    addHistoryPoint(state, total);
    return Response.json({ ok: true });
  });
}
