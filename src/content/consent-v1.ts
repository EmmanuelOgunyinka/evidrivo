/**
 * Version "v1" of the consent copy shown on the student checkpoint page.
 *
 * This is the single source of truth for what a participant is told before
 * they answer anything. `checkpoints.consentVersion` (src/db/schema.ts) and
 * every `consent_events` row records which version a participant saw, so a
 * later wording change must ship as a new `CONSENT_V2` object and a new
 * version string -- never an edit in place to this one, or an old
 * `consent_events` row would point at wording that no longer matches what
 * it says.
 *
 * Written at roughly an 8th-grade reading level: short sentences, plain
 * words, no legal jargon. Every section below is required by the task
 * brief; keep them all if this content is ever revised.
 */
export const CONSENT_V1 = {
  version: "v1",

  purpose: {
    heading: "What this check is for",
    body:
      "Your instructor uses ProofLoop to check that students understand an assignment, " +
      "not to catch anyone doing something wrong. You'll answer three short questions about " +
      "an assignment you already turned in. This helps your instructor see how the class is " +
      "doing and where people might be stuck.",
  },

  voluntary: {
    heading: "Taking part is your choice",
    body:
      "You can say yes or no to taking part. If you say no, nothing bad happens to your " +
      "grade or your standing in the course. You can also stop at any time before you submit " +
      "your answers, with no penalty.",
  },

  dataCollected: {
    heading: "What we collect",
    body:
      "We collect the text you type for the three questions, and the time you submitted them. " +
      "We do not collect your name, your email address, or your student ID. You are only ever " +
      "identified here by a random label, like \"P-014\". Your instructor knows which link is " +
      "yours, because they sent it to you -- nobody else does.",
  },

  aiProvider: {
    heading: "How AI is involved",
    body:
      "A hosted AI service (Anthropic) reads groups of anonymous answers, together with other " +
      "students' answers to the same question, to help sort them into common patterns of " +
      "understanding or confusion. The AI never sees your name or any way to identify you. It " +
      "does not decide your grade, and it does not try to guess whether your answer was written " +
      "by you or by an AI tool -- ProofLoop does not do that, for anyone.",
  },

  whoCanSee: {
    heading: "Who can see your answers",
    body:
      "Your instructor can read the text of your answers, labeled only with your random " +
      "participant code, never your name. The people who run ProofLoop can access the system " +
      "to keep it working, but do not read individual answers as part of routine operation.",
  },

  notGraded: {
    heading: "This does not grade you or accuse you of anything",
    body:
      "Your answers here are not automatically turned into a grade. Nothing you write here can " +
      "automatically trigger an academic misconduct report -- ProofLoop does not detect or flag " +
      "AI use, and it never will. Any decision about your grade or conduct is still made by a " +
      "person, using their own judgment, the same way it always would be.",
  },

  retention: {
    heading: "How long we keep this",
    body:
      // M2 (task-21 review round 1): this used to say deletion happens
      // "after" the course's end date with no number attached, which
      // reads as near-immediate. It actually happens up to 90 days
      // after that date (RETENTION_DAYS in src/server/retention.ts) --
      // this wording is the number docs/data-handling.md already states
      // correctly, made plain for a first-year student rather than an
      // IRB reviewer.
      "Your answers and consent choices are kept until 90 days after the course's end date, " +
      "which your instructor sets when they create the course. Once those 90 days pass, this " +
      "data is automatically and permanently deleted as part of routine cleanup -- you don't " +
      "need to do anything for that to happen. We do not keep it indefinitely, and we do not " +
      "reuse it for a later course.",
  },

  contactAndWithdrawal: {
    heading: "Questions or changing your mind",
    body:
      "If you have questions about this check, ask your instructor -- they can see this same " +
      "consent text. There is no button here for you to delete your own answers yourself. If " +
      "you want them removed before the course's end date, ask your instructor -- they are able " +
      "to request that your responses be deleted. Declining or withdrawing never affects your " +
      "grade.",
  },

  limitations: {
    heading: "Things this can't promise",
    body:
      "This check runs on a normal web page with no special monitoring, so we can't guarantee " +
      "you were never interrupted or that no one else was in the room. The AI summaries are a " +
      "best-effort read of patterns across many answers, not a certain or complete picture, and " +
      "your instructor reviews them rather than acting on them automatically.",
  },

  researchNotice: {
    heading: "About the separate research question",
    body:
      "On the next screen you'll see a second, separate question about whether your anonymous " +
      "answers can also be used for research on how ProofLoop works. That choice is entirely " +
      "optional, is off by default, and has no effect on this check, your grade, or anything " +
      "else -- your instructor is never told how you answered it. Saying yes does not change " +
      "how long we keep your answers: research use follows the exact same retention and " +
      "deletion described above, not a longer or separate schedule.",
  },

  independentContact: {
    heading: "An independent contact for this research",
    body:
      "If you have concerns about this check that you'd rather not raise with your instructor " +
      "-- for example, because they grade your work -- you can also contact: " +
      "[INSTITUTION TO SUPPLY: your institution's research office or IRB name, phone number, " +
      "and email]. Your institution must fill in this contact before this check is used with " +
      "real students.",
  },
} as const;

export type ConsentContentV1 = typeof CONSENT_V1;
