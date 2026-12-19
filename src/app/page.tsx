import Link from "next/link";
import { MobileNavigation } from "@/components/mobile-navigation";
import styles from "./home.module.css";

const steps = [
  ["01", "Start with your assignment", "Add your learning objectives. Draft three short questions that ask students to explain, diagnose, and apply their understanding."],
  ["02", "Invite students to reflect", "Review and approve each question, then share individual checkpoint links. Students respond in their own words."],
  ["03", "See the patterns. Decide what’s next.", "Explore grouped responses, inspect the supporting evidence, and make your own judgment about what students understand."],
];
export default function Home() {
  return <div className={styles.site}>
    <a href="#main" className="skipLink">Skip to content</a>
    <header className={styles.header}>
      <Link href="/" className={styles.brand} aria-label="Evidrivo home"><span className="brandMark" aria-hidden="true">e</span>Evidrivo</Link>
      <MobileNavigation label="Main navigation"><a href="#how-it-works" className={styles.navLink}>How it works</a><a href="#faculty" className={styles.navLink}>For faculty</a><Link href="/sign-in" className={styles.signIn}>Sign in <span aria-hidden="true">↗</span></Link></MobileNavigation>
    </header>
    <main id="main">
      <section className={styles.hero} aria-labelledby="hero-title">
        <div><p className={styles.eyebrow}>A clearer picture of learning</p><h1 id="hero-title">Go beyond the answer.<br /><em>See the understanding.</em></h1><p className={styles.intro}>Turn everyday assignments into meaningful evidence of learning. Short student reflections. Clearer patterns. Your professional judgment, always.</p><div className={styles.heroActions}><Link href="/sign-in" className={styles.primary}>Open your workspace <span aria-hidden="true">→</span></Link><a href="#how-it-works" className={styles.secondary}>Explore how it works <span aria-hidden="true">↓</span></a></div><p className={styles.heroNote}>Built for faculty · No student accounts required</p></div>
        <div className={styles.preview} aria-label="Illustrative example of the faculty review workspace">
          <div className={styles.previewTop}><span>● &nbsp; Faculty workspace</span><span className={styles.example}>Illustrative example</span></div>
          <div className={styles.previewBody}>
            <div className={styles.previewHeading}><div><p className={styles.kicker}>INTRODUCTORY STATISTICS</p><h2>Understanding sampling</h2></div><span className={styles.reviewBadge}>Faculty review</span></div>
            <div className={styles.question}><span className={styles.questionNumber}>01</span><div><p>Explain your reasoning</p><strong>How could the way you select a sample affect your conclusion?</strong></div></div>
            <p className={styles.patternLabel}>Response patterns <span>Explore the evidence</span></p>
            <div className={styles.pattern}><span className={styles.patternIcon} aria-hidden="true">↗</span><div><strong>Connects selection to bias</strong><p>Identifies who may be left out of the sample</p></div><span className={styles.patternArrow} aria-hidden="true">→</span></div>
            <div className={styles.pattern}><span className={styles.patternIconAlt} aria-hidden="true">≈</span><div><strong>Needs a closer look</strong><p>Describes sample size without considering selection</p></div><span className={styles.patternArrow} aria-hidden="true">→</span></div>
            <div className={styles.evidence}><p>STUDENT REASONING · EXAMPLE</p><blockquote>“If we only ask students in the morning class, we might miss people with different schedules.”</blockquote><span>Evidence to explore, with you in control.</span></div>
          </div><div className={styles.previewFooter}>✓ &nbsp; AI-assisted insights. Instructor-led decisions.</div>
        </div>
      </section>
      <div className={styles.principles}><p>Designed around<br /><strong>the way you teach.</strong></p><span>Three purposeful questions</span><span>Student reasoning, made visible</span><span>Faculty in control</span></div>
      <section id="how-it-works" className={styles.workflow} aria-labelledby="workflow-title"><div className={styles.sectionHeading}><p className={styles.eyebrow}>From assignment to insight</p><h2 id="workflow-title">A little reflection.<br />A lot more clarity.</h2><p>One focused checkpoint. Three thoughtful questions. A practical way to see what students can explain and transfer.</p></div><div className={styles.steps}>{steps.map(([number,title,text]) => <article key={number} className={styles.step}><span>{number}</span><h3>{title}</h3><p>{text}</p></article>)}</div></section>
      <section id="faculty" className={styles.faculty} aria-labelledby="faculty-title"><div><p className={styles.eyebrow}>Thoughtful by design</p><h2 id="faculty-title">Support your judgment.<br /><em>Keep it yours.</em></h2><p>Evidrivo helps you review learning evidence, ask better follow-up questions, and decide where to focus your teaching.</p><Link href="/sign-in" className={styles.primary}>Sign in to Evidrivo <span aria-hidden="true">→</span></Link></div><ul className={styles.benefits}><li><span aria-hidden="true">01</span><div><h3>You approve the questions</h3><p>Edit every draft before students see it. Your objectives shape the checkpoint.</p></div></li><li><span aria-hidden="true">02</span><div><h3>You review the evidence</h3><p>Inspect student reasoning, adjust response groups, and override AI-assisted suggestions.</p></div></li><li><span aria-hidden="true">03</span><div><h3>Learning comes first</h3><p>No AI-authorship scores or automated misconduct verdicts. The focus is understanding.</p></div></li></ul></section>
    </main>
    <footer className={styles.footer}><Link href="/" className={styles.brand}><span className="brandMark" aria-hidden="true">e</span>Evidrivo</Link><p>Evidence of learning. Room for judgment.</p><Link href="/sign-in">Faculty sign in <span aria-hidden="true">↗</span></Link></footer>
  </div>;
}
