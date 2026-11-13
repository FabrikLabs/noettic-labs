import { cookies } from "next/headers";
import { AUTH_COOKIE, checkPasscode, tokenFor } from "@/lib/auth";

export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const attempt = String(body.passcode ?? "");
  if (!checkPasscode(attempt)) {
    return Response.json({ error: "That passcode is not right. Try again." }, { status: 401 });
  }
  (await cookies()).set(AUTH_COOKIE, tokenFor(attempt), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: 60 * 60 * 24 * 90,
    path: "/",
  });
  return Response.json({ ok: true });
}
