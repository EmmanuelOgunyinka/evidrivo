import { test, expect } from "@playwright/test";
import { CRON_SECRET } from "./env";
import { COMPLETION_CODE_PATTERN, uniqueEmail, waitForMagicLinkUrl } from "./helpers";

test.describe.configure({ mode: "serial" });

/**
 * The whole path end to end, run as one long test rather than several
 * independent ones: every later step depends on state only the earlier
 * steps in *this* browser session produce (a signed-in instructor, a
 * published checkpoint, submitted responses, a succeeded analysis run).
 * `test.step` still gives per-step names in the report.
 */
test("the whole instructor and participant journey", async ({ page, browser }) => {
  test.setTimeout(180_000);

  const instructorEmail = uniqueEmail("instructor");
  let checkpointId = "";
  const participantLinks: string[] = [];
  const DECLINE_RESEARCH_INDEX = 2; // the third participant declines research consent only
  const participantAnswers: string[][] = [[], [], []];
  const completionCodes: string[] = [];

  await test.step("request a magic link", async () => {
    await page.goto("/sign-in");
    await page.getByLabel("Institutional email address").fill(instructorEmail);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await expect(page.getByRole("heading", { name: "Check your email" })).toBeVisible();
  });

  await test.step("follow the link from the console mailer and sign in", async () => {
    const verifyUrl = await waitForMagicLinkUrl(instructorEmail);
    await page.goto(verifyUrl);
    await page.getByRole("button", { name: "Sign in to Evidrivo" }).click();
    await expect(page).toHaveURL(/\/courses$/);
  });

  await test.step("create a course with an end date", async () => {
    await page.getByLabel("Course name").fill("Intro Statistics — E2E");
    await page.getByLabel("Term").fill("Fall 2026");
    const endsOn = new Date();
    endsOn.setUTCFullYear(endsOn.getUTCFullYear() + 1);
    await page.getByLabel("Course end date").fill(endsOn.toISOString().slice(0, 10));
    await page.getByRole("button", { name: "Add course" }).click();
    await expect(page.getByText("Intro Statistics — E2E")).toBeVisible();
  });

  await test.step("create a checkpoint", async () => {
    await page.getByText("Add a checkpoint").click();
    await page.getByLabel("Checkpoint title").fill("Sampling distributions check-in");
    await page.getByLabel("Assignment text").fill(
      "Students completed a homework set on sampling distributions and p-value interpretation.",
    );
    await page.getByLabel("Learning objectives").fill(
      "Interpret a p-value without inverting the conditional\nExplain how sample size affects standard error",
    );
    await page.getByRole("button", { name: "Create checkpoint" }).click();
    await expect(page).toHaveURL(/\/checkpoints\/[0-9a-f-]{36}\/author$/);
    checkpointId = new URL(page.url()).pathname.split("/")[2];
  });

  await test.step("draft three questions with the fake provider", async () => {
    await page.getByRole("button", { name: "Draft three questions with AI" }).click();
    await expect(page.getByRole("listitem")).toHaveCount(3);
  });

  await test.step("edit one question and approve all three", async () => {
    const items = page.getByRole("listitem");

    await items.nth(0).getByLabel("Question text").fill(
      "In your own words, why does a small p-value not tell you the null hypothesis is unlikely?",
    );
    await items.nth(0).getByRole("button", { name: "Approve this question" }).click();
    await expect(items.nth(0).getByText("Status: Edited")).toBeVisible();

    await items.nth(1).getByRole("button", { name: "Approve this question" }).click();
    await expect(items.nth(1).getByText("Status: Approved")).toBeVisible();

    // Explicit assertion 1: the publish control is unavailable while any
    // question is unapproved, with a visible reason.
    const publishButton = page.getByRole("button", { name: "Publish checkpoint" });
    await expect(publishButton).toHaveAttribute("aria-disabled", "true");
    await expect(
      page.getByText("Every question must be approved before this checkpoint can be published."),
    ).toBeVisible();

    await items.nth(2).getByRole("button", { name: "Approve this question" }).click();
    await expect(items.nth(2).getByText("Status: Approved")).toBeVisible();

    await expect(publishButton).toHaveAttribute("aria-disabled", "false");
    await expect(
      page.getByText("Every question must be approved before this checkpoint can be published."),
    ).toHaveCount(0);
  });

  await test.step("publish the checkpoint", async () => {
    await page.getByRole("button", { name: "Publish checkpoint" }).click();
    await expect(page).toHaveURL(/\/courses$/);
    await page.goto(`/checkpoints/${checkpointId}/author`);
    await expect(page.getByText("Checkpoint status: Published")).toBeVisible();
  });

  await test.step("generate three participant links", async () => {
    await page.getByLabel("Number of links to generate").fill("3");
    await page.getByRole("button", { name: "Generate participant links" }).click();
    await expect(page.getByText(/3 new links generated below\./)).toBeVisible();

    const hrefs = await page.locator('a[href*="/c/"]').evaluateAll(
      (anchors) => anchors.map((a) => (a as HTMLAnchorElement).href),
    );
    expect(hrefs).toHaveLength(3);
    participantLinks.push(...hrefs);
  });

  await test.step("each participant consents, answers, and submits in a fresh browser context", async () => {
    for (let i = 0; i < participantLinks.length; i += 1) {
      const context = await browser.newContext();
      const pPage = await context.newPage();

      await pPage.goto(participantLinks[i]);
      await pPage.getByLabel("I agree to take part in this check-in, as described above.").check();
      if (i !== DECLINE_RESEARCH_INDEX) {
        await pPage
          .getByLabel(
            "I also agree to let my anonymous answers be used for research on how Evidrivo works.",
          )
          .check();
      }
      await pPage.getByRole("button", { name: "Continue" }).click();

      await expect(pPage.getByRole("heading", { name: "Answer these three questions" })).toBeVisible();

      const textboxes = pPage.getByRole("textbox");
      await expect(textboxes).toHaveCount(3);
      for (let q = 0; q < 3; q += 1) {
        const text = `Participant ${i} response to question ${q}: increasing the sample size ` +
          "reduces standard error, so estimates cluster more tightly around the true value.";
        await textboxes.nth(q).fill(text);
        participantAnswers[i].push(text);
      }

      await pPage.getByRole("button", { name: "Review before submitting" }).click();
      await expect(pPage.getByRole("heading", { name: "Review your answers" })).toBeVisible();
      await pPage.getByRole("button", { name: "Submit" }).click();

      await expect(pPage.getByRole("heading", { name: "You're done" })).toBeVisible();
      const code = (await pPage.getByText(COMPLETION_CODE_PATTERN).textContent())?.trim();
      expect(code).toMatch(COMPLETION_CODE_PATTERN);
      completionCodes.push(code!);

      await context.close();
    }
    expect(new Set(completionCodes).size).toBe(3);
  });

  await test.step("a used participant link renders the neutral message, not an error", async () => {
    const context = await browser.newContext();
    const pPage = await context.newPage();
    await pPage.goto(participantLinks[0]);

    // Explicit assertion 2: the same neutral copy as an unknown or closed
    // link -- never anything that would let a visitor infer the link was
    // used before.
    await expect(pPage.getByRole("heading", { name: "This link is not available" })).toBeVisible();
    await expect(
      pPage.getByText("This link is not available. Ask your instructor for a new one."),
    ).toBeVisible();
    await context.close();
  });

  await test.step("close the checkpoint", async () => {
    await page.goto(`/checkpoints/${checkpointId}/author`);
    await page.getByRole("button", { name: "Close checkpoint and start analysis" }).click();
    await expect(page).toHaveURL(new RegExp(`/checkpoints/${checkpointId}/summary$`));
  });

  await test.step("run analysis end-to-end through /api/cron", async () => {
    // Explicit assertion 4: /api/cron works end-to-end through the built
    // app, with the correct bearer token, and the sweep actually ran.
    const response = await page.request.get("/api/cron", {
      headers: { Authorization: `Bearer ${CRON_SECRET}` },
    });
    expect(response.status()).toBe(200);
    const body = await response.json();
    expect(body.jobs.failed).toBe(0);
    // 3 "analysis" jobs (one per question) plus, at minimum on the first
    // cron call of the calendar day, a "retention" job -- both enqueued
    // and run through the same durable queue.
    expect(body.jobs.ran).toBeGreaterThanOrEqual(3);

    // Direct proof the retention job specifically ran through its real,
    // registered handler -- not merely that some job ran. A unit test
    // cannot prove this: module isolation lets a unit test register the
    // handler itself (see progress.md's carried note into Task 20), so
    // only the built app, exercised for real, closes this gap. The route
    // itself reports today's retention job's terminal state (see
    // src/app/api/cron/route.ts) rather than this test opening its own
    // second database connection: this suite runs against either a real,
    // externally-reachable Postgres (CI) or a file-backed PGlite database
    // private to the webServer process (local runs, see
    // tests/e2e/env.ts's PGLITE_E2E_DIR) -- PGlite has no TCP endpoint a
    // second OS process could connect to, so asking the running app
    // itself is the one check that works identically in both.
    const today = new Date().toISOString().slice(0, 10);
    expect(body.retention.idempotencyKey).toBe(`retention-${today}`);
    expect(body.retention.state).toBe("succeeded");
  });

  let firstRunUrl = "";

  await test.step("open the first question's review page", async () => {
    await page.goto(`/checkpoints/${checkpointId}/author`);
    const reviewLinks = page.getByRole("link", { name: "Review clusters" });
    await expect(reviewLinks).toHaveCount(3);
    await reviewLinks.first().click();
    await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}\/review$/);
    firstRunUrl = page.url();
  });

  await test.step("confirm a cluster with a status", async () => {
    await expect(page.getByText("Clusters (1)")).toBeVisible();
    await page.getByRole("button", { name: "Confirm this cluster" }).click();
    await page.getByLabel("Label for this cluster").fill("Correctly reasons about sample size and error");
    await page.getByLabel("Sufficient", { exact: true }).check();
    await page.getByRole("button", { name: "Confirm cluster" }).click();
    await expect(page.getByText("confirmed.")).toBeVisible();
    await expect(page.getByText("Status: Confirmed — Sufficient")).toBeVisible();
  });

  await test.step("resolve the unclustered bucket", async () => {
    await expect(page.getByText(/^1 response has not been grouped into a cluster\.$/)).toBeVisible();

    const unclusteredSection = page.locator("section", { has: page.locator("#unclustered-heading") });
    await unclusteredSection.getByLabel("Move to cluster").selectOption({
      label: "Correctly reasons about sample size and error",
    });

    await expect(page.getByText("Response moved to a different cluster.")).toBeVisible();
    await expect(page.getByText(/^0 responses have not been grouped into a cluster\.$/)).toBeVisible();
  });

  await test.step("mark the run reviewed and see the class summary", async () => {
    await page.getByRole("button", { name: "Mark reviewed" }).click();
    await expect(page.getByText("This run is marked reviewed.")).toBeVisible();

    await page.goto(`/checkpoints/${checkpointId}/summary`);
    await expect(page.getByRole("heading", { name: /Sampling distributions check-in: class summary/ })).toBeVisible();
    await expect(page.getByText("Evidence by objective")).toBeVisible();
    await expect(page.getByText("Confirmed learning patterns")).toBeVisible();
  });

  // C1 fix-wave contract change: the research export used to have its own
  // instructor-facing route (`/checkpoints/[id]/research-export`), and
  // this step used to download it here and assert the declining
  // participant was absent from it. That route is now gone entirely --
  // downloading BOTH it and the instructor CSV for the same checkpoint
  // and diffing them by `response_text` let an instructor determine
  // every participant's research-consent decision, which spec sec. 10.2
  // and the consent copy both promise never happens (see
  // `src/server/export.ts` and `docs/runbook.md`). The research export
  // is now an operator-only path with no HTTP route at all; the
  // consent-gating guarantee this step used to check is covered
  // directly, from every angle, by `tests/integration/export.test.ts`'s
  // "THE CONSENT GATE" tests. This step now asserts the two halves of
  // the actual fix: the instructor CSV still works normally, and the
  // removed route is actually gone from an instructor's own session, not
  // just relinked from the summary page.
  await test.step("download the instructor CSV; the removed research-export route is gone", async () => {
    const instructorCsv = await page.request.get(`/checkpoints/${checkpointId}/export`).then((r) => r.text());
    expect(instructorCsv).toContain("participant_label");

    const decliningParticipantAnswers = participantAnswers[DECLINE_RESEARCH_INDEX];
    for (const answer of decliningParticipantAnswers) {
      // Sanity: the instructor's own export always includes every
      // participant, research consent or not.
      expect(instructorCsv).toContain(answer);
    }

    const researchExportResponse = await page.request.get(`/checkpoints/${checkpointId}/research-export`);
    expect(researchExportResponse.status()).toBe(404);
  });

  // Keep the captured review URL referenced so a future reviewer can see
  // exactly which run the cluster/unclustered assertions above ran
  // against, without re-deriving it from checkpointId.
  expect(firstRunUrl).toMatch(/\/runs\/[0-9a-f-]{36}\/review$/);
});
