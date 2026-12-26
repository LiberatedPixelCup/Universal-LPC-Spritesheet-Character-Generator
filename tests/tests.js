import "./vitest-setup.js";
import { config } from "chai";

config.includeStack = true;
config.truncateThreshold = 0; // Disable truncation of assertion errors

// Import all test files
import "./canvas/canvas-utils_spec.js";
import "./canvas/mask_spec.js";
import "./canvas/download_spec.js";
import "./canvas/draw-frames_spec.js";
import "./canvas/load-images_spec.ts";
import "./canvas/palette-recolor-merge_spec.ts";
import "./canvas/palette-recolor-cache_spec.ts";
import "./canvas/palette-recolor-mode_spec.ts";
import "./canvas/palette-recolor-webgl_spec.ts";
import "./canvas/palette-recolor-deferred_spec.ts";
import "./canvas/palette-recolor-isolation_spec.ts";
import "./canvas/svg-color-variants_spec.ts";
import "./canvas/palette-recolor-preview_spec.ts";
import "./canvas/preview-canvas_spec.js";
import "./canvas/preview-animation_spec.js";
import "./canvas/renderer_spec.ts";
import "./canvas/renderer-composite_spec.ts";
import "./canvas/render-work_spec.ts";
import "./canvas/render-call-count_spec.ts";
import "./components/App_spec.js";
import "./components/advanced/AdvancedTools_spec.js";
import "./components/CollapsibleSection_spec.js";
import "./components/download/Download_spec.js";
import "./components/download/Credits_spec.js";
import "./components/FiltersPanel_spec.js";
import "./utils/render-result_spec.js";
import "./components/filters/AnimationFilters_spec.js";
import "./components/filters/LicenseFilters_spec.js";
import "./components/filters/SearchControl_spec.js";
import "./components/tree/BodyTypeSelector_spec.js";
import "./components/tree/CategoryTree_spec.js";
import "./components/tree/TreeNode_spec.js";
import "./components/tree/ItemWithVariants_spec.js";
import "./components/tree/ItemWithRecolors_spec.js";
import "./components/tree/PaletteSelectModal_spec.js";
import "./components/tree/TreeModels_spec.ts";
import "./components/preview/AnimationPreview_spec.js";
import "./components/preview/FullSpritesheetPreview_spec.js";
import "./components/preview/ScrollableContainer_spec.js";
import "./components/preview/PreviewMetadataLoadingOverlay_spec.js";
import "./components/preview/PinchToZoom_spec.js";
import "./components/selections/CurrentSelections_spec.js";
import "./install-item-metadata_spec.ts";
import "./state/catalog_spec.ts";
import "./state/catalog-getters_spec.js";
import "./state/palettes-custom-color_spec.ts";
import "./state/filters_spec.js";
import "./state/hash_spec.js";
import "./state/json_spec.js";
import "./state/meta_spec.js";
import "./state/palettes_spec.js";
import "./state/path_spec.js";
import "./state/state_spec.js";
import "./utils/fileName_spec.js";
import "./utils/helpers_spec.js";
import "./utils/credits_spec.js";
import "./utils/zip-helpers_spec.js";
import "./utils/zip-export-ui-suspend_spec.js";
import "./state/zip_spec.js";
import "./state/zip-issue-382_spec.js";
import "./performance-profiler_spec.js";

after(async function () {
  if (!globalThis.__coverage__) {
    return;
  }
  this.timeout(15000);
  const id = /Firefox\//.test(navigator.userAgent)
    ? "Firefox"
    : /Edg\//.test(navigator.userAgent)
      ? "Edge"
      : /Chrome\//.test(navigator.userAgent)
        ? "Chrome"
        : /Safari\//.test(navigator.userAgent)
          ? "Safari"
          : "other";
  const res = await fetch(`/__coverage__?id=${encodeURIComponent(id)}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(globalThis.__coverage__),
  });
  if (!res.ok) {
    throw new Error(`coverage POST failed: ${res.status}`);
  }
});

mocha.run();
