"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { isProductionDeployment } from "@/runtime-env";
import { SESSION_COOKIE, consumeMagicLink } from "@/server/auth";

/**
 * I2, part 2: redemption only ever happens from this POST action, never
 * from the GET that renders the confirmation page. Corporate mail
 * security (Defender Safe Links, Proofpoint, and similar) prefetches
 * every link in an email with a plain GET before a person ever sees it
 * -- exactly the institutions this pilot targets. A GET that redeemed
 * the token would be consumed by that prefetch, and the real
 * instructor's click would then fail with "link already used". Moving
 * redemption behind a button a human has to click keeps the scanner's
 * GET harmless.
 */
export async function verifyAction(token: string): Promise<void> {
  const result = await consumeMagicLink(token);
  if (!result) {
    redirect("/sign-in?error=1");
  }

  (await cookies()).set(SESSION_COOKIE, result.sessionToken, {
    httpOnly: true,
    // See src/runtime-env.ts for why this checks isProductionDeployment()
    // rather than a plain `process.env.NODE_ENV === "production"`: the
    // latter folds to `true` unconditionally in any `next build` output,
    // which would mark this cookie Secure even on the plain-HTTP
    // localhost server tests/e2e's journey.spec.ts drives -- a browser
    // silently refuses to store a Secure cookie set over a non-HTTPS
    // connection, which would break every subsequent authenticated
    // request in that suite.
    secure: isProductionDeployment(),
    sameSite: "lax",
    path: "/",
    maxAge: 12 * 60 * 60,
  });

  redirect("/courses");
}
