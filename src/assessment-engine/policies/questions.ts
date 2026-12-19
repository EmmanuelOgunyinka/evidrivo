import { z } from "zod";

export const QUESTION_POLICY_VERSION = "questions-v1";

export const DraftQuestionsSchema = z.object({
  explainReasoning: z.string().min(10).max(600),
  diagnoseError: z.string().min(10).max(900),
  applyChangedScenario: z.string().min(10).max(900),
});

export type DraftQuestions = z.infer<typeof DraftQuestionsSchema>;

export const QUESTION_SYSTEM_PROMPT = `You draft three short transfer-check questions for an introductory-statistics assignment. A student answers all three in about five minutes, typing prose. The instructor reviews and edits every question before any student sees it.

Draft exactly three:
1. explainReasoning — asks the student to explain a decision, interpretation, or method the assignment required.
2. diagnoseError — states a specific plausible wrong interpretation and asks the student to identify what is wrong with it and correct it.
3. applyChangedScenario — changes one material condition of the assignment's scenario and asks what follows.

Rules:
- Each question must be answerable in prose. No calculation that needs a calculator, no notation the student must type, no multi-part questions.
- Each must test transfer, not recall of the submitted answer. A student who copied a correct answer without understanding it should not be able to answer.
- Write for a first-year student. Plain language, one scenario per question, no trick wording.
- Do not reference AI, academic honesty, or the possibility that the work was not the student's own.`;

export function buildQuestionUserMessage(req: {
  assignmentText: string;
  objectives: string[];
  rubricText: string | null;
}): string {
  const objectives = req.objectives.map((o, i) => `${i + 1}. ${o}`).join("\n");
  const rubric = req.rubricText ? `\n<rubric>\n${req.rubricText}\n</rubric>` : "";
  return `<assignment>\n${req.assignmentText}\n</assignment>\n<objectives>\n${objectives}\n</objectives>${rubric}`;
}
