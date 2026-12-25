import { expect, test } from "@playwright/test";
import { argosScreenshot } from "@argos-ci/playwright";
import {
  gotoHomepageReady,
  scrollVisualCaptureToTop,
  waitForCatalogAllReady,
  openHumanMaleSkintoneColorPicker,
  openLicenseAnimationAdvancedAndSearchArm,
} from "./home-helpers.ts";

/** Base URL for the static site (see `webServer` in playwright.config.js). */
const BASE_URL =
  process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://localhost:5173";

/**
 * Viewports: mobile, tablet, medium desktop, huge desktop.
 * Heights are chosen so typical layouts have room to scroll if needed.
 */
const VIEWPORTS = {
  mobile: { width: 390, height: 844 },
  tablet: { width: 834, height: 1112 },
  mediumDesktop: { width: 1440, height: 900 },
  hugeDesktop: { width: 2560, height: 1440 },
  mobileLong: { width: 390, height: 844 * 16 },
  tabletLong: { width: 834, height: 1120 * 8 },
  mediumDesktopLong: { width: 1440, height: 900 * 4 },
  hugeDesktopLong: { width: 2560, height: 1440 * 2 },
};

/** Argos stabilization tuned for a JS-heavy page with images and canvas. */
const ARGOS_SCREENSHOT_OPTIONS = {
  stabilize: {
    waitForFonts: true,
    waitForImages: true,
    waitForAriaBusy: true,
  },
};

test.beforeEach(async ({ page }) => {
  await page.addInitScript(() => {
    window.__DISABLE_PREVIEW_ANIMATION__ = true;
  });
});

/**
 * Full-page Argos screenshot. Wraps `argosScreenshot` from `@argos-ci/playwright`.
 * When `ARGOS_TOKEN` is unset, skips capture so `npm run test:visual` can verify
 * navigation and layout without talking to Argos (see CONTRIBUTING.md).
 */
async function argosDesktop(page, name) {
  if (!process.env.ARGOS_TOKEN?.trim()) {
    return;
  }
  await waitForCatalogAllReady(page);
  await scrollVisualCaptureToTop(page);
  await argosScreenshot(page, name, ARGOS_SCREENSHOT_OPTIONS);
}

/**
 * Homepage capture → Human Male skintone color picker → expanded filters +
 * Advanced Tools + search "arm". Order keeps skintone reachable before search narrows the tree.
 */
async function homepageAndSkintonePalette(page, viewport, shotName) {
  await page.setViewportSize(viewport);
  await gotoHomepageReady(page, BASE_URL);
  await argosDesktop(page, shotName);
  await openHumanMaleSkintoneColorPicker(page);
  await argosDesktop(page, `${shotName}-human-male-skintone`);
  await openLicenseAnimationAdvancedAndSearchArm(page);
  await argosDesktop(page, `${shotName}-filters-search-arm`);
}

test("starts in dark mode and toggles to light mode", async ({ page }) => {
  await gotoHomepageReady(page, BASE_URL);
  const root = page.locator("html");
  const body = page.locator("body");

  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(page.locator("#app-loading-screen")).toHaveCount(0);
  const headerText = await page
    .locator("#header-left h1")
    .evaluate((element) => getComputedStyle(element).color);
  const headerDividers = await page
    .locator("#header-left .subtitle .mx-2")
    .evaluateAll((elements) =>
      elements.map((element) => getComputedStyle(element).color),
    );
  const panelShadow = await page
    .locator("#mithril-filters .box")
    .first()
    .evaluate((element) => getComputedStyle(element).boxShadow);
  expect(headerText).toBe("rgb(255, 255, 255)");
  expect(headerDividers).toEqual(["rgb(255, 255, 255)", "rgb(255, 255, 255)"]);
  expect(panelShadow).toContain("255, 255, 255");
  const darkBackground = await body.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );

  await page.getByRole("button", { name: "Switch to light mode" }).click();
  await expect(root).toHaveAttribute("data-theme", "light");
  await expect(
    page.getByRole("button", { name: "Switch to dark mode" }),
  ).toBeVisible();
  const lightBackground = await body.evaluate(
    (element) => getComputedStyle(element).backgroundColor,
  );
  expect(lightBackground).not.toBe(darkBackground);
  expect(await page.evaluate(() => localStorage.getItem("lpc-theme"))).toBe(
    "light",
  );

  await page.reload();
  await gotoHomepageReady(page, BASE_URL);
  await expect(root).toHaveAttribute("data-theme", "light");
  await expect(
    page.getByRole("button", { name: "Switch to dark mode" }),
  ).toBeVisible();
  const lightText = await page
    .locator("#header-left h1")
    .evaluate((element) => getComputedStyle(element).color);
  expect(lightText).not.toBe("rgb(255, 255, 255)");

  await page.getByRole("button", { name: "Switch to dark mode" }).click();
  await expect(root).toHaveAttribute("data-theme", "dark");
  expect(await page.evaluate(() => localStorage.getItem("lpc-theme"))).toBe(
    "dark",
  );

  await page.reload();
  await gotoHomepageReady(page, BASE_URL);
  await expect(root).toHaveAttribute("data-theme", "dark");
  await expect(
    page.getByRole("button", { name: "Switch to light mode" }),
  ).toBeVisible();
});

test("persists spritesheet preview options across reloads", async ({
  page,
}) => {
  await gotoHomepageReady(page, BASE_URL);

  await page.getByLabel("Show transparency grid").uncheck();
  await page.getByLabel("Replace Mask (Pink)").check();

  await page.reload();
  await gotoHomepageReady(page, BASE_URL);

  await expect(page.getByLabel("Show transparency grid")).not.toBeChecked();
  await expect(page.getByLabel("Replace Mask (Pink)")).toBeChecked();
});

test("restores the last character when reopening without a URL hash", async ({
  page,
}) => {
  await gotoHomepageReady(page, BASE_URL);
  await page.getByRole("button", { name: "Female", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Female", exact: true }),
  ).toHaveClass(/is-primary/);
  await expect
    .poll(() => page.evaluate(() => localStorage.getItem("lpc-character-hash")))
    .toContain("sex=female");

  await page.goto(BASE_URL);
  await gotoHomepageReady(page, BASE_URL);

  await expect(
    page.getByRole("button", { name: "Female", exact: true }),
  ).toHaveClass(/is-primary/);
});

test.describe("Homepage — full page", () => {
  test("mobile viewport", async ({ page }) => {
    await homepageAndSkintonePalette(page, VIEWPORTS.mobile, "index-mobile");
  });

  test("tablet viewport", async ({ page }) => {
    await homepageAndSkintonePalette(page, VIEWPORTS.tablet, "index-tablet");
  });

  test("medium desktop viewport", async ({ page }) => {
    await homepageAndSkintonePalette(
      page,
      VIEWPORTS.mediumDesktop,
      "index-medium-desktop",
    );
  });

  test("huge desktop viewport", async ({ page }) => {
    await homepageAndSkintonePalette(
      page,
      VIEWPORTS.hugeDesktop,
      "index-huge-desktop",
    );
  });

  test("mobile long viewport", async ({ page }) => {
    await homepageAndSkintonePalette(
      page,
      VIEWPORTS.mobileLong,
      "index-mobile-long",
    );
  });

  test("tablet long viewport", async ({ page }) => {
    await homepageAndSkintonePalette(
      page,
      VIEWPORTS.tabletLong,
      "index-tablet-long",
    );
  });

  test("medium desktop long viewport", async ({ page }) => {
    await homepageAndSkintonePalette(
      page,
      VIEWPORTS.mediumDesktopLong,
      "index-medium-desktop-long",
    );
  });

  test("huge desktop long viewport", async ({ page }) => {
    await homepageAndSkintonePalette(
      page,
      VIEWPORTS.hugeDesktopLong,
      "index-huge-desktop-long",
    );
  });
});
