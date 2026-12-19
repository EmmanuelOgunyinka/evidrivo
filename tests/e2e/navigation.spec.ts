import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { uniqueEmail, waitForMagicLinkUrl } from "./helpers";

test("public mobile disclosure is accessible and cleans up after selection and resize", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  await expect(toggle).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const bounds = await toggle.boundingBox();
  expect(bounds!.width).toBeGreaterThanOrEqual(44);
  expect(bounds!.height).toBeGreaterThanOrEqual(44);
  for (let i = 0; i < 3; i++) {
    await toggle.click();
    await expect(page.getByRole("link", { name: "How it works", exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Close navigation" }).click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
  }
  await toggle.focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Tab");
  await expect(page.getByRole("link", { name: "How it works", exact: true })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await toggle.click();
  for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("link", { name: "Open your workspace" })).toBeFocused();
  await toggle.click();
  await page.getByText("Evidence of learning. Room for judgment.", { exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await page.getByRole("link", { name: "For faculty", exact: true }).click();
  await expect(page).toHaveURL(/#faculty$/);
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  expect((await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze()).violations).toEqual([]);
  await page.screenshot({ path: test.info().outputPath("mobile-navigation.png"), fullPage: false });
  await page.setViewportSize({ width: 1024, height: 900 });
  await expect(toggle).toBeHidden();
  await expect(page.getByRole("link", { name: "How it works", exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("desktop-home.png"), fullPage: false });
  await page.getByRole("link", { name: "How it works", exact: true }).focus();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await expect(toggle).toBeFocused();
  // An intentional click outside navigation must not be mistaken for
  // focus lost because CSS hides a link during a breakpoint change.
  await page.setViewportSize({ width: 1024, height: 900 });
  await page.getByRole("link", { name: "How it works", exact: true }).focus();
  await page.getByRole("heading", { level: 1 }).click();
  await page.setViewportSize({ width: 375, height: 812 });
  await expect(toggle).not.toBeFocused();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await toggle.click();
  await page.getByRole("link", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
});

test("faculty disclosure preserves authenticated navigation and server sign-out", async ({ page }) => {
  const email = uniqueEmail("mobile-faculty");
  await page.goto("/sign-in");
  await page.getByLabel("Institutional email address").fill(email);
  await page.getByRole("button", { name: "Email me a sign-in link" }).click();
  await page.goto(await waitForMagicLinkUrl(email));
  await page.getByRole("button", { name: "Sign in to Evidrivo" }).click();
  await page.setViewportSize({ width: 320, height: 812 });
  const toggle = page.getByRole("button", { name: "Toggle navigation" });
  await toggle.click();
  await expect(page.getByRole("link", { name: "Courses", exact: true })).toBeVisible();
  await expect(page.getByText(email, { exact: true }).filter({ visible: true })).toBeVisible();
  await page.getByRole("link", { name: "Courses", exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await page.getByRole("button", { name: "Sign out", exact: true }).click();
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto("/courses");
  await expect(page).toHaveURL(/\/sign-in$/);
});
