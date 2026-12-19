"use server";

import { headers } from "next/headers";
import { requestMagicLink } from "@/server/auth";

function clientIp(hdrs: Awaited<ReturnType<typeof headers>>): string | null {
  // Behind a reverse proxy (the normal deploy shape here), the proxy sets
  // one of these; the first entry of x-forwarded-for is the original
  // client. Neither header is present on a direct connection, so this
  // can legitimately be null -- I4's IP throttle simply does not apply
  // to that request, and the per-email throttle still does.
  const forwardedFor = hdrs.get("x-forwarded-for");
  if (forwardedFor) return forwardedFor.split(",")[0]?.trim() ?? null;
  return hdrs.get("x-real-ip");
}

export async function signInAction(_prev: unknown, formData: FormData) {
  const email = String(formData.get("email") ?? "");
  if (!email.includes("@")) {
    return { error: "Enter the email address your institution knows you by." };
  }
  const ip = clientIp(await headers());
  await requestMagicLink(email, { ip });
  // Always the same message, whether or not the account exists, and
  // regardless of whether the request was throttled or fell outside a
  // configured domain allowlist -- none of that is observable from here.
  return { sent: true as const };
}
