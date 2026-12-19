import Link from "next/link";
import { verifyAction } from "./actions";
import styles from "./verify.module.css";

/**
 * I2, part 2: this page only ever renders a confirmation and a button --
 * it never redeems the token itself, because it's reached by a plain
 * GET, and a GET is exactly what a corporate mail scanner (Defender Safe
 * Links, Proofpoint) issues automatically before a person ever opens the
 * email. Redemption happens only in verifyAction, a POST server action
 * behind the button below.
 */
export default async function VerifyPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>;
}) {
  const { token } = await searchParams;

  if (!token) {
    return (
      <main className={styles.main}>
        <h1 className={styles.title}>This sign-in link is incomplete</h1>
        <p>
          It&apos;s missing its token, so Evidrivo can&apos;t use it.{" "}
          <Link href="/sign-in">Request a new sign-in link</Link>.
        </p>
      </main>
    );
  }

  const verifyBound = verifyAction.bind(null, token);

  return (
    <main className={styles.main}>
      <h1 className={styles.title}>Sign in to Evidrivo</h1>
      <p className={styles.body}>
        Select the button below to finish signing in. This confirms it was
        you who opened the link, not an automated link scanner -- so no
        one is signed in until you press it.
      </p>
      <form action={verifyBound}>
        <button type="submit" className={styles.button}>
          Sign in to Evidrivo
        </button>
      </form>
    </main>
  );
}
