import { test, expect, type Page } from "@playwright/test";
import { CRON_SECRET } from "./env";
import { uniqueEmail, waitForMagicLinkUrl } from "./helpers";

/**
 * Visual capture of the faculty cluster-review flow at matching desktop
 * and mobile widths. Opt-in: runs only when REVIEW_CAPTURE_DIR is set, so
 * the normal suite is unaffected. Every response below is synthetic
 * fixture text; the fake provider produces the grouping.
 *
 *   REVIEW_CAPTURE_DIR=./captures/after npx playwright test review-capture
 */
const captureDir = process.env.REVIEW_CAPTURE_DIR;
test.skip(!captureDir, "Set REVIEW_CAPTURE_DIR to capture review-flow screenshots.");

const SIZES = [
  { name: "desktop", width: 1440, height: 900 },
  { name: "mobile", width: 390, height: 844 },
] as const;

const ANSWERS = [
  "A larger sample shrinks the standard error because it divides by the square root of n, so the estimate varies less between samples.",
  "Increasing n makes the sampling distribution narrower. I think this is because more data averages out random variation.",
  "The standard error goes down when the sample grows, but I am not sure whether it halves when n doubles.",
  "More students in the sample means a more reliable mean, since outliers have less pull on the average.",
  "Sample size does not matter if the sample is random; randomness alone makes the estimate accurate.",
];

async function shoot(page: Page, label: string) {
  for (const size of SIZES) {
    await page.setViewportSize({ width: size.width, height: size.height });
    await page.waitForTimeout(150);
    await page.screenshot({ path: `${captureDir}/${label}-${size.name}.png`, fullPage: true });
  }
  await page.setViewportSize({ width: 1440, height: 900 });
}

test("capture faculty cluster review flow", async ({ browser }) => {
  test.setTimeout(240_000);
  const context = await browser.newContext();
  const page = await context.newPage();

  const email = uniqueEmail("capture-instructor");
  await page.goto("/sign-in");
  await page.getByLabel("Institutional email address").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await waitForMagicLinkUrl(email));
  await page.getByRole("button", { name: "Sign in to Evidrivo" }).click();

  await page.getByLabel("Course name").fill("Introductory Statistics");
  await page.getByLabel("Term").fill("Fall 2026");
  const endsOn = new Date();
  endsOn.setUTCFullYear(endsOn.getUTCFullYear() + 1);
  await page.getByLabel("Course end date").fill(endsOn.toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Add course" }).click();

  await page.getByText("Add a checkpoint").click();
  await page.getByLabel("Checkpoint title").fill("Sampling distributions check-in");
  await page.getByLabel("Assignment text").fill("Explain how sample size affects the standard error of the mean.");
  await page.getByLabel("Learning objectives").fill("Explain the relationship between sample size and standard error");
  await page.getByRole("button", { name: "Create checkpoint" }).click();
  await expect(page).toHaveURL(/\/checkpoints\/[0-9a-f-]{36}\/author$/);
  const checkpointId = new URL(page.url()).pathname.split("/")[2];

  await page.getByRole("button", { name: "Draft three questions with AI" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(3);
  for (let i = 0; i < 3; i += 1) {
    await page.getByRole("listitem").nth(i).getByRole("button", { name: "Approve this question" }).click();
  }
  await page.getByRole("button", { name: "Publish checkpoint" }).click();
  await expect(page).toHaveURL(/\/courses$/);

  await page.goto(`/checkpoints/${checkpointId}/author`);
  await page.getByLabel("Number of links to generate").fill(String(ANSWERS.length));
  await page.getByRole("button", { name: "Generate participant links" }).click();
  await expect(page.getByText(new RegExp(`${ANSWERS.length} new links generated below\\.`))).toBeVisible();
  const hrefs = await page.locator('a[href*="/c/"]').evaluateAll(
    (anchors) => anchors.map((a) => (a as HTMLAnchorElement).href),
  );

  for (const [index, url] of hrefs.entries()) {
    const studentContext = await browser.newContext();
    const student = await studentContext.newPage();
    await student.goto(url);
    await student.getByLabel("I agree to take part in this check-in, as described above.").check();
    await student.getByRole("button", { name: "Continue" }).click();
    const boxes = student.getByRole("textbox");
    await expect(boxes).toHaveCount(3);
    for (let q = 0; q < 3; q += 1) await boxes.nth(q).fill(ANSWERS[index]);
    await student.getByRole("button", { name: "Review before submitting" }).click();
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await expect(student.getByRole("heading", { name: "You're done" })).toBeVisible();
    await studentContext.close();
  }

  await page.goto(`/checkpoints/${checkpointId}/author`);
  await page.getByRole("button", { name: "Close checkpoint and start analysis" }).click();
  await expect(page).toHaveURL(/\/summary$/);
  const cron = await page.request.get("/api/cron", { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
  expect(cron.ok()).toBe(true);

  await page.goto(`/checkpoints/${checkpointId}/author`);
  // Hold the client-side navigation's server request so the streaming
  // loading state is visible long enough to capture (timing only).
  let release!: () => void;
  const gate = new Promise<void>((resolve) => { release = resolve; });
  await page.route("**/runs/**", async (route) => {
    if (route.request().headers()["rsc"]) await gate;
    await route.continue();
  });
  await page.getByRole("link", { name: "Review clusters" }).first().click();
  const loadingText = page.getByText("Loading responses and suggested groups…");
  if (await loadingText.waitFor({ timeout: 5_000 }).then(() => true, () => false)) {
    await page.screenshot({ path: `${captureDir}/00-loading-desktop.png`, fullPage: true });
  }
  release();
  await page.unroute("**/runs/**");
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}\/review$/);
  await expect(page.locator("h1").first()).toBeVisible();
  await shoot(page, "01-board");

  await page.getByRole("button", { name: "Confirm this cluster" }).click();
  await shoot(page, "02-confirm-open");

  await page.getByLabel("Label for this cluster").fill("Links sample size to spread of the estimate");
  await page.getByLabel("Sufficient", { exact: true }).check();
  await page.getByRole("button", { name: "Confirm cluster", exact: true }).click();
  await expect(page.getByText("Status: Confirmed — Sufficient")).toBeVisible();
  await shoot(page, "03-confirmed");

  const unclusteredSection = page.locator("section", { has: page.locator("#unclustered-heading") });
  await unclusteredSection.getByLabel("Move to cluster").selectOption({
    label: "Links sample size to spread of the estimate",
  });
  await expect(page.getByText("Response moved to a different cluster.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Undo move" })).toBeVisible();
  await shoot(page, "05-moved-feedback");

  await page.getByRole("button", { name: "Reject this cluster" }).click();
  await expect(page.getByRole("button", { name: "Keep cluster" })).toBeVisible();
  await shoot(page, "06-reject-confirm");
  await page.getByRole("button", { name: "Keep cluster" }).click();

  await page.goto("/runs/00000000-0000-4000-8000-000000000000/review");
  await shoot(page, "04-unavailable");

  await context.close();
});
