import Link from "next/link";
import { MobileNavigation } from "@/components/mobile-navigation";
import { requireInstructor } from "@/server/checkpoints";
import { signOutAction } from "./sign-out-action";
import styles from "./layout.module.css";

export default async function InstructorLayout({ children }: { children: React.ReactNode }) {
  const instructor = await requireInstructor();

  return (
    <>
      <a href="#workspace-content" className="skipLink">Skip to content</a>
      <header className={styles.header}>
        <Link href="/" className={styles.brand} aria-label="Evidrivo home">
          <span className="brandMark" aria-hidden="true">e</span>Evidrivo
        </Link>
        <MobileNavigation label="Workspace navigation"><Link href="/courses">Courses</Link><Link href="/">Home</Link>
        <div className={styles.account}>
          <span className={styles.email}>{instructor.email}</span>
          <form action={signOutAction}>
            <button type="submit" className={styles.signOut}>
              Sign out
            </button>
          </form>
        </div>
        </MobileNavigation>
      </header>
      <main id="workspace-content" className={styles.content}>{children}</main>
    </>
  );
}
