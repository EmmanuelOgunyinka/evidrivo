import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { CRON_SECRET } from "./env";
import { uniqueEmail, waitForMagicLinkUrl } from "./helpers";

const widths = [320, 360, 375, 390, 414, 768, 1024, 1440];

async function checkWidths(page: Page, state: string, accessibility = true) {
  for (const width of widths) {
    await page.setViewportSize({ width, height: 900 });
    await expect(page.locator("h1").first()).toBeVisible();
    // Find clipped elements even when an ancestor hides document overflow.
    const overflow = await page.evaluate(() => {
      const viewport = document.documentElement.clientWidth;
      return Array.from(document.body.querySelectorAll<HTMLElement>("*"))
        .filter((el) => {
          const box = el.getBoundingClientRect();
          if (!box.width || !box.height || getComputedStyle(el).visibility === "hidden") return false;
          // Wide tables may scroll within an explicitly labelled region.
          if (el.parentElement?.closest('[data-scroll-region="table"]')) return false;
          return box.right > viewport + 1 || box.left < -1;
        }).map(el => `${el.tagName}.${el.className}`).slice(0, 12);
    });
    expect(overflow, `${state} at ${width}px clips elements`).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1), `${state} document overflow at ${width}`).toBe(true);
    if (accessibility && [320, 768, 1440].includes(width)) {
      const result = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(result.violations, `${state} axe at ${width}: ${JSON.stringify(result.violations)}`).toEqual([]);
    }
  }
  if (["populated summary", "group review and ungrouped responses", "course and checkpoint form"].includes(state)) {
    await page.setViewportSize({ width: 390, height: 900 });
    await page.screenshot({ path: test.info().outputPath(`${state.replaceAll(" ", "-")}-mobile.png`), fullPage: true });
  }
}

test("public and authentication states fit all requested widths", async ({ page }) => {
  test.setTimeout(180_000);
  for (const [route, state] of [["/", "homepage"], ["/sign-in", "sign-in"], ["/verify", "invalid verification"], ["/c/invalid-token", "unavailable student link"]]) {
    await page.goto(route);
    await checkWidths(page, state);
  }
});

test("faculty and student workflow fits all requested widths with long content", async ({ page, browser }) => {
  test.setTimeout(300_000);
  const email = uniqueEmail("responsive-very-long-institutional-faculty-address");
  await page.goto("/sign-in");
  await page.getByLabel("Institutional email address").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await waitForMagicLinkUrl(email));
  await checkWidths(page, "verify confirmation");
  await page.getByRole("button", { name: "Sign in to Evidrivo" }).click();
  await checkWidths(page, "empty courses");
  const courseName = "InterdisciplinaryEvidenceAndReasoning".repeat(3);
  await page.getByLabel("Course name").fill(courseName);
  await page.getByLabel("Term").fill("Extended interdisciplinary autumn term");
  const end = new Date(); end.setUTCFullYear(end.getUTCFullYear() + 1);
  await page.getByLabel("Course end date").fill(end.toISOString().slice(0, 10));
  let releaseRequest!: () => void;
  const requestGate = new Promise<void>(resolve => { releaseRequest = resolve; });
  // Hold one local server action so the real pending UI can be checked at
  // every width. This changes timing only; server validation stays intact.
  await page.route("**/courses", async route => {
    if (route.request().method() === "POST") await requestGate;
    await route.continue();
  });
  try {
    await page.getByRole("button", { name: "Add course" }).click();
    await expect(page.getByRole("button", { name: "Adding…" })).toBeDisabled();
    await checkWidths(page, "course action pending");
  } finally {
    releaseRequest();
  }
  await expect(page.getByRole("heading", { name: courseName, exact: true })).toBeVisible();
  await page.unroute("**/courses");
  await page.getByText("Add a checkpoint").click();
  await page.getByLabel("Checkpoint title").fill("EvidenceAndUnderstanding".repeat(3));
  await page.getByLabel("Assignment text").fill("Explain a sampling decision and how it affects inference.");
  await page.getByLabel("Learning objectives").fill(" ");
  await page.getByRole("button", { name: "Create checkpoint" }).click();
  const checkpointForm = page.locator("form").filter({ has: page.getByLabel("Checkpoint title") });
  await expect(checkpointForm.getByRole("alert")).toBeVisible();
  await checkWidths(page, "checkpoint validation error");
  await page.getByLabel("Checkpoint title").fill("EvidenceAndUnderstanding".repeat(3));
  await page.getByLabel("Assignment text").fill("Explain a sampling decision and how it affects inference.");
  await page.getByLabel("Learning objectives").fill("ExplainReasoningAcrossComplexContexts".repeat(3));
  await checkWidths(page, "course and checkpoint form");
  await page.getByRole("button", { name: "Create checkpoint" }).click();
  await expect(page).toHaveURL(/\/checkpoints\/[0-9a-f-]{36}\/author$/);
  const author = page.url();
  const id = author.split("/").at(-2)!;
  await checkWidths(page, "empty authoring");
  await page.getByRole("button", { name: "Draft three questions with AI" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(3);
  for (let i = 0; i < 3; i++) await page.getByRole("listitem").nth(i).getByRole("button", { name: "Approve this question" }).click();
  await checkWidths(page, "approved authoring");
  await page.getByRole("button", { name: "Publish checkpoint" }).click();
  await expect(page).toHaveURL(/\/courses$/);
  await page.goto(author);
  await page.getByLabel("Number of links to generate").fill("2");
  await page.getByRole("button", { name: "Generate participant links" }).click();
  await expect(page.locator('a[href*="/c/"]')).toHaveCount(2);
  await checkWidths(page, "participant links");
  const links = await page.locator('a[href*="/c/"]').evaluateAll(nodes => nodes.map(node => (node as HTMLAnchorElement).href));
  for (const link of links) {
    const context = await browser.newContext();
    const student = await context.newPage();
    await student.goto(link);
    await checkWidths(student, "student consent");
    await student.getByLabel("I agree to take part in this check-in, as described above.").check();
    await student.getByRole("button", { name: "Continue" }).click();
    const fields = student.getByRole("textbox");
    for (let q = 0; q < 3; q++) await fields.nth(q).fill("ReasoningWithAnUnbrokenLongWord".repeat(4) + " A broader sample reduces selection bias.");
    await checkWidths(student, "student answers");
    await student.getByRole("button", { name: "Review before submitting" }).click();
    await checkWidths(student, "student review");
    await student.getByRole("button", { name: "Submit", exact: true }).click();
    await checkWidths(student, "student completion");
    await context.close();
  }
  await page.getByRole("button", { name: "Close checkpoint and start analysis" }).click();
  await expect(page).toHaveURL(/\/summary$/);
  await checkWidths(page, "queued summary");
  const cron = await page.request.get("/api/cron", { headers: { Authorization: `Bearer ${CRON_SECRET}` } });
  expect(cron.ok()).toBe(true);
  await page.goto(author);
  await page.getByRole("link", { name: "Review clusters" }).first().click();
  await checkWidths(page, "group review and ungrouped responses");
  await page.getByRole("button", { name: "Confirm this cluster" }).click();
  await checkWidths(page, "confirmation controls");
  await page.getByLabel("Label for this cluster").fill("Connected reasoning pattern");
  await page.getByLabel("Sufficient", { exact: true }).check();
  await page.getByRole("button", { name: "Confirm cluster", exact: true }).click();
  await page.goto(`/checkpoints/${id}/summary`);
  await checkWidths(page, "populated summary");
  const table = page.getByRole("region", { name: "Evidence by objective table" });
  await page.setViewportSize({ width: 320, height: 900 });
  await table.focus();
  await page.keyboard.press("ArrowRight");
  await expect.poll(() => table.evaluate(el => el.scrollLeft)).toBeGreaterThan(0);
  const detail = page.locator('a[href*="/participants/"]').first();
  await detail.click();
  await checkWidths(page, "participant detail");
  await page.goto(`/checkpoints/00000000-0000-0000-0000-000000000000/summary`);
  await checkWidths(page, "unavailable checkpoint");
});
