// Main entry point - initializes and mounts the Mithril application

import m from "mithril";
import "./styles/critical-entry.scss";
import "./vendor-globals.ts";
import {
  createLoadedCatalog,
  installCatalogReadinessHooksForVisualTooling,
} from "./install-item-metadata.ts";
import { createApplicationModels } from "./models/application.ts";

// Import debug first so `window.DEBUG` is set before other modules run.
import { debugLog, getDebugParam } from "./utils/debug.ts";

export { getDebugParam };

// Import canvas renderer
import * as canvasRenderer from "./canvas/renderer.ts";

// Import palette recoloring
import {
  getRecolorStats,
  resetRecolorStats,
  setPaletteRecolorMode,
  getPaletteRecolorConfig,
} from "./canvas/palette-recolor.ts";
import type {
  RecolorStats,
  RecolorMode,
  RecolorConfig,
} from "./canvas/palette-recolor.ts";

declare global {
  interface Window {
    /** Console-only diagnostic; logs and returns recolor pipeline stats. */
    getPaletteRecolorStats?: () => RecolorStats;
    /** Console-only diagnostic; resets the recolor stats counters. */
    resetPaletteRecolorStats?: () => void;
    /** Console-only; force the recolor mode. */
    setPaletteRecolorMode?: (mode: RecolorMode) => void;
    /** Console-only; reads current recolor config. */
    getPaletteRecolorConfig?: () => RecolorConfig;
    /** Set by main.ts after boot; awaited inside the DOMContentLoaded handler. */
    setDefaultSelections?: () => Promise<void>;
  }
}

// Expose palette recolor stats globally
window.getPaletteRecolorStats = () => {
  const stats = getRecolorStats();
  const total = stats.webgl + stats.cpu + stats.fallback;
  debugLog("📊 Palette Recolor Statistics:");
  debugLog(
    `  WebGL (GPU): ${stats.webgl} (${total ? ((stats.webgl / total) * 100).toFixed(1) : 0}%)`,
  );
  debugLog(
    `  CPU: ${stats.cpu} (${total ? ((stats.cpu / total) * 100).toFixed(1) : 0}%)`,
  );
  debugLog(
    `  Fallback: ${stats.fallback} (${total ? ((stats.fallback / total) * 100).toFixed(1) : 0}%)`,
  );
  debugLog(`  Total: ${total}`);
  return stats;
};
window.resetPaletteRecolorStats = resetRecolorStats;
window.setPaletteRecolorMode = setPaletteRecolorMode;
window.getPaletteRecolorConfig = getPaletteRecolorConfig;

// Import state management
import {
  configureStateCatalog,
  createState,
  initState,
} from "./state/state.ts";
import { initHashChangeListener } from "./state/hash.ts";

// Import components
import { App } from "./components/App.ts";
import { AnimationPreview } from "./components/preview/AnimationPreview.ts";
import { FullSpritesheetPreview } from "./components/preview/FullSpritesheetPreview.ts";

// Import performance profiler
import { PerformanceProfiler } from "./performance-profiler.ts";

// Start metadata fetch at entry-module time so it overlaps HTML parse.
const applicationCatalog = createLoadedCatalog();
const applicationState = createState();
const applicationModels = createApplicationModels(
  applicationCatalog,
  applicationState,
);
configureStateCatalog(applicationCatalog);
installCatalogReadinessHooksForVisualTooling(applicationCatalog);

// DEBUG mode will be turned on if on localhost and off in production
// but this can be overridden by adding debug=(true|false) to the querystring.
export const DEBUG = getDebugParam();

// Initialize performance profiler (uses same DEBUG flag as console logging)
export const profiler = new PerformanceProfiler({
  enabled: DEBUG,
  verbose: false,
  logSlowOperations: true,
});

// Always expose profiler globally for manual control (window.DEBUG is set in utils/debug.ts)
window.profiler = profiler;

// Expose canvas renderer to global scope for compatibility
window.canvasRenderer = canvasRenderer;

// Expose initialization function to be called after canvas is ready
window.setDefaultSelections = async function () {
  await initState(applicationState);
};

// TODO: this dynamic import doesn't actually load the deferred CSS in prod.
// `load-deferred-styles.ts` has no JS exports (only `import "./deferred-entry.scss"`),
// so after transpile the module body is empty; Rolldown collapses the dynamic
// `import()` to `Promise.resolve({})` and the CSS chunk never runs. The CSS file IS
// emitted to dist/ and registered in `__vite__mapDeps`, but this bundle's preload
// helper only handles `<link rel="modulepreload">` (JS), not `<link rel="stylesheet">`
// (CSS) — so the file sits there unloaded.
//
// We're currently surviving because every class used at runtime also lives in the
// critical CSS chunk (kept in sync by the PurgeCSS plugin scanning sources/). If a
// future class lands only in `deferred-entry.scss` consumers, it'll silently break.
//
// Fix sketch: delete `load-deferred-styles.ts` and replace this line with
//   import deferredCssHref from "./styles/deferred-entry.scss?url";
//   ...inject <link rel="stylesheet" href={deferredCssHref}> via requestIdleCallback.
// The `?url` import has a real binding so Rolldown can't optimize it away, and the
// manual link injection bypasses the missing CSS branch in the preload helper.
void import("./styles/load-deferred-styles.ts");

/** Guard hash hydration and initial rendering after index + lite are registered. */
let hashHydrationInitDone = false;

// Wait for DOM to be ready, then mount UI; catalog may already be loading or ready.
document.addEventListener("DOMContentLoaded", () => {
  const themeToggle = document.getElementById("theme-toggle")!;
  const setThemeToggleLabel = (theme: "dark" | "light") => {
    const nextThemeLabel =
      theme === "dark" ? "Switch to light mode" : "Switch to dark mode";
    themeToggle.textContent = theme === "dark" ? "☀" : "☾";
    themeToggle.setAttribute("aria-label", nextThemeLabel);
    themeToggle.title = nextThemeLabel;
  };
  setThemeToggleLabel(
    document.documentElement.dataset.theme === "light" ? "light" : "dark",
  );

  themeToggle.addEventListener("click", () => {
    const theme =
      document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = theme;
    setThemeToggleLabel(theme);
    try {
      localStorage.setItem("lpc-theme", theme);
    } catch (error) {
      console.error("Could not save the theme preference:", error);
    }
  });

  // Mount roots are static markup in index.html; assert non-null.
  // main.ts is the composition root; App and sibling previews receive the same catalog.
  m.mount(document.getElementById("mithril-filters")!, {
    view: () =>
      m(App, {
        catalog: applicationCatalog,
        state: applicationState,
        models: applicationModels,
      }),
  });
  m.mount(document.getElementById("mithril-preview")!, {
    view: () =>
      m(AnimationPreview, {
        catalog: applicationCatalog,
        state: applicationState,
      }),
  });
  m.mount(document.getElementById("mithril-spritesheet-preview")!, {
    view: () =>
      m(FullSpritesheetPreview, {
        catalog: applicationCatalog,
        state: applicationState,
      }),
  });

  clearShellLoadingClass();

  void (async () => {
    await Promise.all([
      applicationCatalog.ready.onIndexReady,
      applicationCatalog.ready.onLiteReady,
    ]);
    if (hashHydrationInitDone) return;
    hashHydrationInitDone = true;

    canvasRenderer.initCanvas();

    initHashChangeListener(applicationCatalog, applicationState);

    // Before first render: overlay uses this; during render, `isRenderingCharacter` hides overlay.
    applicationState.previewBootstrapRenderDone = true;

    if (window.setDefaultSelections) {
      await window.setDefaultSelections();
    }

    m.redraw();
    document.getElementById("app-loading-screen")?.remove();
  })();
});

/** Strips shell spinner from Mithril mount roots only (see index.html), not in-component spinners. */
const SHELL_LOADING_ROOT_IDS = [
  "mithril-filters",
  "mithril-preview",
  "mithril-spritesheet-preview",
];

function clearShellLoadingClass(): void {
  for (const id of SHELL_LOADING_ROOT_IDS) {
    document.getElementById(id)?.classList.remove("loading");
  }
}
