// Called once every trading day by the host's scheduler (see vercel.json).
import { runBot } from "@/lib/bot";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    if (req.headers.get("authorization") !== `Bearer ${secret}`) {
      return Response.json({ error: "Not allowed." }, { status: 401 });
    }
  } else if (process.env.NODE_ENV === "production") {
    return Response.json({ error: "Set CRON_SECRET to enable the daily check." }, { status: 401 });
  }

  try {
    return Response.json(await runBot());
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}
