import { isSignedIn, unauthorized } from "@/lib/auth";
import { runOnState } from "@/lib/bot";
import { addActivity, withState } from "@/lib/store";

export const maxDuration = 60;

export async function POST(req: Request) {
  if (!(await isSignedIn())) return unauthorized();
  const body = await req.json().catch(() => ({}));

  if (body.action === "pause") {
    return withState(async (state) => {
      if (state.botOn) {
        state.botOn = false;
        addActivity(state, {
          kind: "bot_off",
          title: "You paused the bot",
          why: "It will not buy or sell anything until you start it again. What you already hold stays as it is.",
        });
      }
      return Response.json({ ok: true, message: "The bot is paused." });
    });
  }

  if (body.action === "start") {
    try {
      return await withState(async (state) => {
        const hasMoney = state.cash > 0 || Object.keys(state.positions).length > 0;
        if (!hasMoney) {
          return Response.json({ error: "Add practice money first." }, { status: 400 });
        }
        if (!state.botOn) {
          state.botOn = true;
          addActivity(state, {
            kind: "bot_on",
            title: "You started the bot",
            why: "It checks the market once every trading day and only acts when its rules say so.",
          });
        }
        const result = await runOnState(state, { manual: true });
        return Response.json({ ok: true, message: result.message, status: result.status });
      });
    } catch (err) {
      return Response.json(
        { error: `The bot is on, but today's check failed: ${(err as Error).message}` },
        { status: 502 },
      );
    }
  }

  return Response.json({ error: "Unknown action." }, { status: 400 });
}
