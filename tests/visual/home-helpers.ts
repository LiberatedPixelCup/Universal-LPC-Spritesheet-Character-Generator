/**
 * Reset window and internal scroll regions so full-page captures align across viewports.
 */
import type { Page } from "@playwright/test";

declare global {
  interface Window {
    __LPC_waitCatalogIndexReady?: () => Promise<void>;
    __LPC_waitCatalogLiteReady?: () => Promise<void>;
    __LPC_waitCatalogAllReady?: () => Promise<void>;
    __LPC_arePaletteModalMetadataChunksReady?: () => boolean;
  }
}

export async function scrollVisualCaptureToTop(page: Page): Promise<void> {
  await page.evaluate(() => {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    document.querySelectorAll(".scrollable-container").forEach((el) => {
      if (el instanceof HTMLElement) {
        el.scrollTop = 0;
        el.scrollLeft = 0;
      }
    });
  });
}

/**
 * Shared homepage navigation + readiness wait for visual tests and tooling scripts.
 *
 * Await catalog readiness when the build exposes
 * `globalThis.__LPC_waitCatalogAllReady` (see `sources/state/catalog.ts`).
 * Otherwise, if `__LPC_arePaletteModalMetadataChunksReady` exists, wait until it is true
 * (so palette controls are not shown while the UI still says “Loading layer data…”).
 * Legacy dists without those hooks: only then fall back to “#mithril-filters”
 * no longer showing the first-paint loading shell (or the older root spinner).
 */
export async function waitForCatalogAllReady(page: Page): Promise<void> {
  /* Playwright: options are the 3rd arg; the 2nd is passed to the page function. */
  await page.waitForFunction(
    () => {
      if (typeof window.__LPC_waitCatalogAllReady === "function") {
        return true;
      }
      const el = document.getElementById("mithril-filters");
      if (
        !el ||
        el.classList.contains("loading") ||
        el.querySelector(".loading-shell-filters")
      ) {
        return false;
      }
      if (
        typeof window.__LPC_arePaletteModalMetadataChunksReady === "function"
      ) {
        return window.__LPC_arePaletteModalMetadataChunksReady();
      }
      return true;
    },
    undefined,
    { timeout: 120_000 },
  );
  if (
    await page.evaluate(
      () => typeof window.__LPC_waitCatalogAllReady === "function",
    )
  ) {
    await page.evaluate(() => window.__LPC_waitCatalogAllReady?.());
  }
}

/** Catalog + preview canvases ready. Call after `page.goto` (any query/hash). */
export async function waitForHomepageReady(page: Page): Promise<void> {
  try {
    await page.waitForLoadState("networkidle", { timeout: 45_000 });
  } catch {
    // Some environments never reach idle (long-polling, etc.); continue.
  }
  await waitForCatalogAllReady(page);
  await page.waitForSelector("#mithril-preview canvas", {
    state: "visible",
    timeout: 120_000,
  });
  await page.waitForFunction(
    () => {
      const preview = document.getElementById("mithril-preview");
      const sheet = document.getElementById("mithril-spritesheet-preview");
      if (!preview || !sheet) {
        return false;
      }
      return (
        !preview.querySelector(".loading") && !sheet.querySelector(".loading")
      );
    },
    undefined,
    { timeout: 120_000 },
  );
  await page.evaluate(
    () =>
      new Promise((resolve) => {
        requestAnimationFrame(() => {
          requestAnimationFrame(() => {
            resolve(undefined);
          });
        });
      }),
  );
  await scrollVisualCaptureToTop(page);
}

export async function gotoHomepageReady(
  page: Page,
  baseUrl = process.env.PLAYWRIGHT_TEST_BASE_URL ?? "http://127.0.0.1:4173",
): Promise<void> {
  const normalized = `${baseUrl.replace(/\/$/, "")}/`;
  await page.goto(normalized, { waitUntil: "load" });
  await waitForHomepageReady(page);
}

/**
 * Expands Head → Heads → Human Heads → Human Male and scrolls the inline
 * Skintone color picker into view. The top-level "Head" row must be expanded first.
 */
export async function openHumanMaleSkintoneColorPicker(
  page: Page,
): Promise<void> {
  const tree = page.locator("#chooser-column");
  const clickTreeLabel = async (exact: string) => {
    const row = tree.locator("div.tree-label").filter({
      has: page.getByText(exact, { exact: true }),
    });
    row.first().evaluate((el) => (el.style.scrollMarginTop = "-12px"));
    await row.first().scrollIntoViewIfNeeded();
    await row.first().click();
  };

  await clickTreeLabel("Head");
  await clickTreeLabel("Heads");
  await clickTreeLabel("Human Heads");
  await clickTreeLabel("Human Male");

  const skintoneLabel = tree
    .locator(".palette-recolor-item label")
    .filter({ hasText: /^Skintone$/ });
  const picker = skintoneLabel
    .locator("xpath=..")
    .locator(".palette-color-picker");
  await picker.scrollIntoViewIfNeeded();
  await page.mouse.move(0, 0);
}

/**
 * Expands License Filters, Animation Filters, and Advanced Tools, then sets the
 * asset search query to "arm" (tree filters client-side; waits for a visible match).
 */
export async function openLicenseAnimationAdvancedAndSearchArm(
  page: Page,
): Promise<void> {
  const licenseCol = page.locator("div.filters-column").first();
  const licenseTreeLabel = licenseCol.locator("div.tree-label").first();
  licenseTreeLabel.evaluate((el) => (el.style.scrollMarginTop = "-12px"));
  await licenseTreeLabel.scrollIntoViewIfNeeded();
  await licenseTreeLabel.click();

  const animCol = page.locator("div.filters-column").nth(1);
  const animTreeLabel = animCol.locator("div.tree-label").first();
  animTreeLabel.evaluate((el) => (el.style.scrollMarginTop = "-12px"));
  await animTreeLabel.scrollIntoViewIfNeeded();
  await animTreeLabel.click();

  const advancedHeader = page.locator(".collapsible-header").filter({
    has: page.getByRole("heading", { name: "Advanced Tools", exact: true }),
  });
  advancedHeader.evaluate((el) => (el.style.scrollMarginTop = "-12px"));
  await advancedHeader.scrollIntoViewIfNeeded();
  await advancedHeader.click();
  await page.locator("#customFileInput").waitFor({ state: "visible" });

  const search = page.locator("input[type=search][placeholder=Search]");
  search.evaluate((el) => (el.style.scrollMarginTop = "-12px"));
  await search.scrollIntoViewIfNeeded();
  await search.fill("arm");
  await page
    .locator("#chooser-column .search-result")
    .first()
    .waitFor({ state: "visible", timeout: 60_000 });

  await page.mouse.move(0, 0);
}
