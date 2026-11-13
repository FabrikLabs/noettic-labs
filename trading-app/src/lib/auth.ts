// Optional passcode so a hosted copy of the app is not open to anyone with the link.
// Set APP_PASSCODE to turn it on. Leave it unset when running on your own computer.

import { createHmac, timingSafeEqual } from "crypto";
import { cookies } from "next/headers";

export const AUTH_COOKIE = "sprout_auth";

export function passcodeRequired(): boolean {
  return Boolean(process.env.APP_PASSCODE);
}

export function tokenFor(passcode: string): string {
  return createHmac("sha256", passcode).update("sprout-session").digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function checkPasscode(attempt: string): boolean {
  const real = process.env.APP_PASSCODE ?? "";
  return real.length > 0 && safeEqual(tokenFor(attempt), tokenFor(real));
}

export async function isSignedIn(): Promise<boolean> {
  if (!passcodeRequired()) return true;
  const cookie = (await cookies()).get(AUTH_COOKIE)?.value ?? "";
  return safeEqual(cookie, tokenFor(process.env.APP_PASSCODE!));
}

export function unauthorized(): Response {
  return Response.json({ error: "Please enter your passcode." }, { status: 401 });
}
