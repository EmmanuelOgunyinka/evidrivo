import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { CRON_SECRET } from "./env";
import { uniqueEmail, waitForMagicLinkUrl } from "./helpers";

test.describe.configure({ mode: "serial" });

/**
 * Records every event type registered on `window`/`document`/any element
 * from page load onward, via a page-level init script (so it captures
 * everything -- including listeners a library attaches before any of our
 * own code runs) rather than trying to enumerate listeners after the
 * fact, which the DOM has no public API for.
 */
async function trackRegisteredEventTypes(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const registered = new Set<string>();
    (window as unknown as { __registeredEventTypes: Set<string> }).__registeredEventTypes = registered;
    const original = EventTarget.prototype.addEventListener;
    EventTarget.prototype.addEventListener = function (
      this: EventTarget,
      type: string,
      ...rest: unknown[]
    ) {
      registered.add(type);
      return original.apply(this, [type, ...rest] as Parameters<typeof original>);
    };
  });
}

async function registeredEventTypes(page: Page): Promise<string[]> {
  return page.evaluate(
    () => Array.from((window as unknown as { __registeredEventTypes: Set<string> }).__registeredEventTypes ?? []),
  );
}

/**
 * Product-identity constraint, not just an accessibility one: a
 * low-stakes check-in must never register the handlers that make a page
 * read as surveillance (tab-away detection, blur/refocus tracking). See
 * src/app/c/[token]/checkpoint-form.tsx's own doc comment.
 *
 * "paste" is deliberately not checked here (fix-round-1,
 * task-20-report.md): React itself unconditionally registers a
 * document-level "paste" listener on every page it hydrates, as
 * internal plumbing for its `onBeforeInput` synthetic event (see
 * react-dom's event-plugin registration:
 * `registerTwoPhaseEvent("onBeforeInput", ["compositionend", "keypress",
 * "textInput", "paste"])`) -- completely unconditional on whether any
 * component actually uses `onPaste`/`onBeforeInput`, and present on
 * every React app regardless of application code. Tracking bare
 * `addEventListener` calls therefore cannot distinguish that from a
 * hand-written paste-blocking handler; `assertPasteIsNotBlocked` below
 * checks the thing that actually matters instead -- that pasting is
 * never intercepted or prevented.
 */
function assertNoSurveillanceHandlers(types: string[]): void {
  for (const forbidden of ["visibilitychange", "blur"]) {
    expect(types, `page registered a "${forbidden}" handler`).not.toContain(forbidden);
  }
}

/**
 * The behavioural half of the "no paste blocking" constraint (see
 * assertNoSurveillanceHandlers's comment on why a bare
 * addEventListener("paste", ...) check can't be used): dispatches a real
 * paste event at the given field and confirms nothing called
 * `preventDefault()` on it. React's own unconditional internal "paste"
 * listener (see above) never does; a hand-written paste-blocking handler
 * would.
 */
async function assertPasteIsNotBlocked(page: Page, fieldSelector: string): Promise<void> {
  const defaultPrevented = await page.evaluate((selector) => {
    const field = document.querySelector(selector);
    if (!field) throw new Error(`no element matched ${selector}`);
    const event = new ClipboardEvent("paste", { bubbles: true, cancelable: true });
    field.dispatchEvent(event);
    return event.defaultPrevented;
  }, fieldSelector);
  expect(defaultPrevented, "pasting into the field was blocked (preventDefault called)").toBe(false);
}

test("consent page and checkpoint form: zero axe violations, full label coverage, no surveillance handlers", async ({
  browser,
}) => {
  test.setTimeout(120_000);

  // --- Setup: an instructor publishes a checkpoint and generates one
  // participant link. This uses the same UI path as tests/e2e/journey.spec.ts
  // (there is no other way to reach a live, unconsumed participant link).
  const instructorEmail = uniqueEmail("a11y-instructor");
  const instructorContext = await browser.newContext();
  const instructorPage = await instructorContext.newPage();

  await instructorPage.goto("/sign-in");
  await instructorPage.getByLabel("Institutional email address").fill(instructorEmail);
  await instructorPage.getByRole("button", { name: "Email me a sign-in link" }).click();
  const verifyUrl = await waitForMagicLinkUrl(instructorEmail);
  await instructorPage.goto(verifyUrl);
  await instructorPage.getByRole("button", { name: "Sign in to Evidrivo" }).click();

  await instructorPage.getByLabel("Course name").fill("A11y Fixture Course");
  await instructorPage.getByLabel("Term").fill("Fall 2026");
  const endsOn = new Date();
  endsOn.setUTCFullYear(endsOn.getUTCFullYear() + 1);
  await instructorPage.getByLabel("Course end date").fill(endsOn.toISOString().slice(0, 10));
  await instructorPage.getByRole("button", { name: "Add course" }).click();

  await instructorPage.getByText("Add a checkpoint").click();
  await instructorPage.getByLabel("Checkpoint title").fill("A11y fixture checkpoint");
  await instructorPage.getByLabel("Assignment text").fill("Fixture assignment text for accessibility checks.");
  await instructorPage.getByLabel("Learning objectives").fill("Fixture objective");
  await instructorPage.getByRole("button", { name: "Create checkpoint" }).click();
  await expect(instructorPage).toHaveURL(/\/checkpoints\/[0-9a-f-]{36}\/author$/);

  await instructorPage.getByRole("button", { name: "Draft three questions with AI" }).click();
  await expect(instructorPage.getByRole("listitem")).toHaveCount(3);
  const items = instructorPage.getByRole("listitem");
  for (let i = 0; i < 3; i += 1) {
    await items.nth(i).getByRole("button", { name: "Approve this question" }).click();
  }
  await expect(instructorPage.getByRole("button", { name: "Publish checkpoint" })).toHaveAttribute(
    "aria-disabled", "false",
  );
  await instructorPage.getByRole("button", { name: "Publish checkpoint" }).click();
  await expect(instructorPage).toHaveURL(/\/courses$/);

  // publishAction redirects to /courses without the checkpoint id in the
  // URL, so re-derive it from the course list's own link to the
  // checkpoint's author page.
  await instructorPage.goto("/courses");
  const authorHref = await instructorPage
    .locator('a[href*="/checkpoints/"][href$="/author"]')
    .first()
    .getAttribute("href");
  const resolvedCheckpointId = authorHref!.split("/")[2];

  await instructorPage.goto(`/checkpoints/${resolvedCheckpointId}/author`);
  await instructorPage.getByLabel("Number of links to generate").fill("1");
  await instructorPage.getByRole("button", { name: "Generate participant links" }).click();
  const participantUrl = await instructorPage
    .locator('a[href*="/c/"]')
    .first()
    .evaluate((a) => (a as HTMLAnchorElement).href);

  // --- The consent page, in its pristine (nothing agreed yet) state.
  const studentContext = await browser.newContext();
  const studentPage = await studentContext.newPage();
  await trackRegisteredEventTypes(studentPage);
  await studentPage.goto(participantUrl);

  await expect(studentPage.getByRole("heading", { name: "Before you begin" })).toBeVisible();

  // Every form control on the consent page resolves via getByLabel.
  await expect(
    studentPage.getByLabel("I agree to take part in this check-in, as described above."),
  ).toHaveCount(1);
  await expect(
    studentPage.getByLabel(
      "I also agree to let my anonymous answers be used for research on how Evidrivo works.",
    ),
  ).toHaveCount(1);

  const consentAxe = await new AxeBuilder({ page: studentPage }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(consentAxe.violations, JSON.stringify(consentAxe.violations, null, 2)).toEqual([]);

  // --- Agree, and move to the checkpoint form.
  await studentPage.getByLabel("I agree to take part in this check-in, as described above.").check();
  await studentPage.getByRole("button", { name: "Continue" }).click();
  await expect(studentPage.getByRole("heading", { name: "Answer these three questions" })).toBeVisible();

  // Every form control on the checkpoint form resolves via getByLabel:
  // one labelled textarea per question.
  const textboxes = studentPage.getByRole("textbox");
  await expect(textboxes).toHaveCount(3);
  for (const prefix of ["Explain your reasoning", "Diagnose the error", "Apply to a changed scenario"]) {
    await expect(studentPage.getByLabel(new RegExp(`^${prefix}:`))).toHaveCount(1);
  }

  const checkpointAxe = await new AxeBuilder({ page: studentPage }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(checkpointAxe.violations, JSON.stringify(checkpointAxe.violations, null, 2)).toEqual([]);

  // Product-identity constraint: neither the consent page nor the
  // checkpoint form ever registered a visibilitychange/blur handler, from
  // initial load through agreeing and reaching the form; and pasting into
  // an answer field is never blocked (see assertNoSurveillanceHandlers's
  // comment for why "paste" itself isn't checked via addEventListener).
  assertNoSurveillanceHandlers(await registeredEventTypes(studentPage));
  await assertPasteIsNotBlocked(studentPage, "textarea");

  await studentContext.close();
  await instructorContext.close();
});

test("cluster-review board: zero axe violations, full keyboard operability, text-conveyed unclustered state", async ({
  browser,
}) => {
  test.setTimeout(120_000);

  const instructorEmail = uniqueEmail("a11y-review-instructor");
  const context = await browser.newContext();
  const page = await context.newPage();

  await page.goto("/sign-in");
  await page.getByLabel("Institutional email address").fill(instructorEmail);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  const verifyUrl = await waitForMagicLinkUrl(instructorEmail);
  await page.goto(verifyUrl);
  await page.getByRole("button", { name: "Sign in to Evidrivo" }).click();

  await page.getByLabel("Course name").fill("A11y Review Course");
  await page.getByLabel("Term").fill("Fall 2026");
  const endsOn = new Date();
  endsOn.setUTCFullYear(endsOn.getUTCFullYear() + 1);
  await page.getByLabel("Course end date").fill(endsOn.toISOString().slice(0, 10));
  await page.getByRole("button", { name: "Add course" }).click();

  await page.getByText("Add a checkpoint").click();
  await page.getByLabel("Checkpoint title").fill("A11y review checkpoint");
  await page.getByLabel("Assignment text").fill("Fixture assignment text for the review-board check.");
  await page.getByLabel("Learning objectives").fill("Fixture objective");
  await page.getByRole("button", { name: "Create checkpoint" }).click();
  await expect(page).toHaveURL(/\/checkpoints\/[0-9a-f-]{36}\/author$/);
  const checkpointId = new URL(page.url()).pathname.split("/")[2];

  await page.getByRole("button", { name: "Draft three questions with AI" }).click();
  await expect(page.getByRole("listitem")).toHaveCount(3);
  const items = page.getByRole("listitem");
  for (let i = 0; i < 3; i += 1) {
    await items.nth(i).getByRole("button", { name: "Approve this question" }).click();
  }
  await page.getByRole("button", { name: "Publish checkpoint" }).click();
  await expect(page).toHaveURL(/\/courses$/);

  await page.goto(`/checkpoints/${checkpointId}/author`);
  await page.getByLabel("Number of links to generate").fill("2");
  await page.getByRole("button", { name: "Generate participant links" }).click();
  // Fix-round-1 (task-20-report.md): without this wait, evaluateAll below
  // ran against whatever the DOM happened to hold at that exact instant --
  // it doesn't auto-retry the way a Playwright `expect(locator)` assertion
  // does -- and raced the server action's React re-render, intermittently
  // finding 0 links even though generation had genuinely succeeded (the
  // page snapshot at failure time showed both links present). Mirrors the
  // wait tests/e2e/journey.spec.ts's equivalent step already has.
  await expect(page.getByText(/2 new links generated below\./)).toBeVisible();
  const hrefs = await page.locator('a[href*="/c/"]').evaluateAll(
    (anchors) => anchors.map((a) => (a as HTMLAnchorElement).href),
  );
  expect(hrefs).toHaveLength(2);

  // Two participants submit, so each question's analysis run has exactly
  // two responses -- the fake provider's auto-clustering (see
  // src/providers/fake.ts) always groups every response but the last,
  // guaranteeing exactly one cluster and exactly one unclustered response.
  for (const url of hrefs) {
    const pContext = await browser.newContext();
    const pPage = await pContext.newPage();
    await pPage.goto(url);
    await pPage.getByLabel("I agree to take part in this check-in, as described above.").check();
    await pPage.getByRole("button", { name: "Continue" }).click();
    const boxes = pPage.getByRole("textbox");
    await expect(boxes).toHaveCount(3);
    for (let q = 0; q < 3; q += 1) {
      await boxes.nth(q).fill(`Fixture answer ${q} discussing sample size and standard error.`);
    }
    await pPage.getByRole("button", { name: "Review before submitting" }).click();
    await pPage.getByRole("button", { name: "Submit" }).click();
    await expect(pPage.getByRole("heading", { name: "You're done" })).toBeVisible();
    await pContext.close();
  }

  await page.goto(`/checkpoints/${checkpointId}/author`);
  await page.getByRole("button", { name: "Close checkpoint and start analysis" }).click();
  await expect(page).toHaveURL(new RegExp(`/checkpoints/${checkpointId}/summary$`));

  const cronResponse = await page.request.get("/api/cron", {
    headers: { Authorization: `Bearer ${CRON_SECRET}` },
  });
  expect(cronResponse.status()).toBe(200);
  const cronBody = await cronResponse.json();
  expect(cronBody.jobs.failed).toBe(0);

  await page.goto(`/checkpoints/${checkpointId}/author`);
  await page.getByRole("link", { name: "Review clusters" }).first().click();
  await expect(page).toHaveURL(/\/runs\/[0-9a-f-]{36}\/review$/);

  await expect(page.getByText("Clusters (1)")).toBeVisible();

  // The Unclustered bucket's state is conveyed in text.
  await expect(page.getByText(/^1 response has not been grouped into a cluster\.$/)).toBeVisible();

  // Every form control on the board resolves via getByLabel: "Move to
  // cluster" appears once per member (2 here: one in the cluster, one in
  // the unclustered bucket).
  await expect(page.getByLabel("Move to cluster")).toHaveCount(2);

  const axeResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axeResults.violations, JSON.stringify(axeResults.violations, null, 2)).toEqual([]);

  // --- Fully keyboard-operable: Tab reaches the cluster button, Enter
  // selects it.
  const clusterButton = page.getByRole("button", { name: /Not yet reviewed/ }).first();
  let reachedByTab = false;
  for (let i = 0; i < 40 && !reachedByTab; i += 1) {
    await page.keyboard.press("Tab");
    reachedByTab = await clusterButton.evaluate((el) => el === document.activeElement);
  }
  expect(reachedByTab, "Tab never reached the cluster button").toBe(true);

  await page.keyboard.press("Enter");
  await expect(clusterButton).toHaveAttribute("aria-current", "true");

  // --- The "Move to cluster" select in the Unclustered bucket reassigns
  // a member with no pointer event at all.
  const unclusteredSection = page.locator("section", { has: page.locator("#unclustered-heading") });
  const moveSelect = unclusteredSection.getByLabel("Move to cluster");

  await moveSelect.evaluate((el) => {
    const counts = { pointerdown: 0, mousedown: 0, click: 0 };
    (el as unknown as { __pointerCounts: typeof counts }).__pointerCounts = counts;
    for (const type of Object.keys(counts) as (keyof typeof counts)[]) {
      el.addEventListener(type, () => {
        counts[type] += 1;
      });
    }
  });

  await moveSelect.focus();
  await expect(moveSelect).toBeFocused();
  // A native, closed <select> commits a new value on ArrowDown/ArrowUp
  // without needing Enter -- this dispatches only keyboard events.
  await page.keyboard.press("ArrowDown");

  const pointerCounts = await moveSelect.evaluate(
    (el) => (el as unknown as { __pointerCounts: Record<string, number> }).__pointerCounts,
  );
  expect(pointerCounts).toEqual({ pointerdown: 0, mousedown: 0, click: 0 });

  await expect(page.getByText(/Response moved to/)).toBeVisible();
  await expect(page.getByText(/^0 responses have not been grouped into a cluster\.$/)).toBeVisible();

  await context.close();
});
