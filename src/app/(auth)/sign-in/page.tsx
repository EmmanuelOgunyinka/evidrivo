"use client";

import { useActionState, useEffect, useRef } from "react";
import Link from "next/link";
import { signInAction } from "./actions";
import styles from "./sign-in.module.css";

export default function SignInPage() {
  const [state, action, pending] = useActionState(signInAction, {} as never);
  const sent = Boolean(state && "sent" in state);
  const error = state && "error" in state ? (state as { error: string }).error : null;
  const confirmHeadingRef = useRef<HTMLHeadingElement>(null);

  // I7: move focus to the confirmation heading once it appears. The
  // submit button that had focus unmounts along with the form, and
  // without this the focus silently falls back to <body> -- a keyboard
  // user submits the product's only form and lands nowhere.
  useEffect(() => {
    if (sent) confirmHeadingRef.current?.focus();
  }, [sent]);

  return (
    <main className={styles.main}>
      <aside className={styles.introduction}>
        <Link href="/" className={styles.brand}><span className="brandMark" aria-hidden="true">e</span>Evidrivo</Link>
        <div><p className={styles.eyebrow}>YOUR FACULTY WORKSPACE</p><h2>A clearer view of<br /><em>what students understand.</em></h2><p>Create thoughtful checkpoints. Explore student reasoning. Keep your professional judgment at the center.</p></div>
        <p className={styles.asideNote}>Evidence of learning. Room for judgment.</p>
      </aside>
      <section className={styles.panel} aria-labelledby="sign-in-title">
      <Link href="/" className={styles.back}>← Back to home</Link>
      <p className={styles.eyebrow}>WELCOME BACK</p>
      <h1 id="sign-in-title" className={styles.title}>Sign in to Evidrivo</h1>
      {!sent && <p className={styles.description}>Your next insight starts here. We’ll email you a secure sign-in link.</p>}

      {/*
        I7: this live region is always in the DOM, empty until there is
        something to say. A region created at the same moment its
        content is set is often missed by assistive tech -- it has to
        already exist for the announcement to reliably fire.
      */}
      <p role="status" aria-live="polite" className={styles.status}>
        {sent
          ? "If that address belongs to an instructor account, a sign-in link is on its way. Open it and confirm to finish signing in -- the link works once and expires in 15 minutes."
          : ""}
      </p>

      {sent ? (
        <h2 ref={confirmHeadingRef} tabIndex={-1} className={styles.confirmHeading}>
          Check your email
        </h2>
      ) : (
        <form action={action}>
          <div className={styles.field}>
            <label htmlFor="email" className={styles.label}>
              Institutional email address
            </label>
            <input
              id="email"
              name="email"
              type="email"
              autoComplete="email"
              required
              placeholder="you@institution.edu"
              className={styles.input}
            />
          </div>
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          <button type="submit" disabled={pending} className={styles.button}>
            {pending ? "Sending…" : "Email me a sign-in link"}
          </button>
        </form>
      )}
      {!sent && <p className={styles.help}>No password needed. Each link works once and expires in 15 minutes. Use the address associated with your instructor account.</p>}
      </section>
    </main>
  );
}
