"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SESSION_COOKIE, signOut } from "@/server/auth";

/**
 * I6: there was previously no way to end a session -- it just lived for
 * its full 12-hour lifetime with no revocation path. This deletes the
 * session row (so the token is dead even if the cookie survives on a
 * shared machine) and clears the cookie.
 */
export async function signOutAction(): Promise<void> {
  const store = await cookies();
  await signOut(store.get(SESSION_COOKIE)?.value);
  store.delete(SESSION_COOKIE);
  redirect("/sign-in");
}
