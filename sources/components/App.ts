// Main app component
import m from "mithril";
import type { Selections, State } from "../state/state.ts";
import { getHash, syncSelectionsToHash } from "../state/hash.ts";
import { savePersistentCharacterHash } from "../state/preferences.ts";
import type { CatalogReader } from "../state/catalog.ts";
import { Download } from "./download/Download.ts";
import { FiltersPanel } from "./FiltersPanel.ts";
import { Credits } from "./download/Credits.ts";
import { AdvancedTools } from "./advanced/AdvancedTools.ts";
import { renderCharacter } from "../canvas/renderer.ts";
import type { ApplicationModels } from "../models/application.ts";

/** App threads the catalog owned by application bootstrap through the UI. */
type AppAttrs = {
  catalog: CatalogReader;
  state: State;
  models: ApplicationModels;
};

type AppState = {
  prevSelections: string;
  prevBodyType: string;
  prevCustomImage: HTMLImageElement | null;
  prevCustomZPos: number;
  historyReady: boolean;
  historySnapshot: EditSnapshot;
  undoStack: EditSnapshot[];
  redoStack: EditSnapshot[];
  onKeyDown: (event: KeyboardEvent) => void;
};

type EditSnapshot = {
  selections: Selections;
  bodyType: string;
  customUploadedImage: HTMLImageElement | null;
  customImageZPos: number;
};

function createEditSnapshot(state: State): EditSnapshot {
  return {
    selections: JSON.parse(JSON.stringify(state.selections)) as Selections,
    bodyType: state.bodyType,
    customUploadedImage: state.customUploadedImage,
    customImageZPos: state.customImageZPos,
  };
}

function snapshotsEqual(left: EditSnapshot, right: EditSnapshot): boolean {
  return (
    JSON.stringify(left.selections) === JSON.stringify(right.selections) &&
    left.bodyType === right.bodyType &&
    left.customUploadedImage === right.customUploadedImage &&
    left.customImageZPos === right.customImageZPos
  );
}

function isTextEditingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable || target.closest("[contenteditable='true']")) {
    return true;
  }
  if (target instanceof HTMLTextAreaElement) return true;
  if (target instanceof HTMLInputElement) {
    return !["color", "checkbox", "range", "button", "submit", "file"].includes(
      target.type,
    );
  }
  return false;
}

function restoreEditSnapshot(state: State, snapshot: EditSnapshot): void {
  state.selections = JSON.parse(
    JSON.stringify(snapshot.selections),
  ) as Selections;
  state.bodyType = snapshot.bodyType;
  state.customUploadedImage = snapshot.customUploadedImage;
  state.customImageZPos = snapshot.customImageZPos;
}

export const App: m.Component<AppAttrs, AppState> = {
  oninit(vnode) {
    const { state } = vnode.attrs;
    // Track previous state to detect changes
    vnode.state.prevSelections = JSON.stringify(state.selections);
    vnode.state.prevBodyType = state.bodyType;
    vnode.state.prevCustomImage = state.customUploadedImage;
    vnode.state.prevCustomZPos = state.customImageZPos;
    vnode.state.historyReady = state.previewBootstrapRenderDone;
    vnode.state.historySnapshot = createEditSnapshot(state);
    vnode.state.undoStack = [];
    vnode.state.redoStack = [];
    vnode.state.onKeyDown = (event) => {
      if (
        (!event.ctrlKey && !event.metaKey) ||
        event.altKey ||
        isTextEditingTarget(event.target)
      ) {
        return;
      }

      const key = event.key.toLowerCase();
      const isUndo = key === "z" && !event.shiftKey;
      const isRedo = key === "y" || (key === "z" && event.shiftKey);
      if (!isUndo && !isRedo) return;

      event.preventDefault();
      if (!vnode.state.historyReady) return;

      const source = isUndo ? vnode.state.undoStack : vnode.state.redoStack;
      const destination = isUndo
        ? vnode.state.redoStack
        : vnode.state.undoStack;
      const nextSnapshot = source.pop();
      if (!nextSnapshot) return;

      destination.push(createEditSnapshot(vnode.attrs.state));
      restoreEditSnapshot(vnode.attrs.state, nextSnapshot);
      vnode.state.historySnapshot = createEditSnapshot(vnode.attrs.state);
      m.redraw();
    };
  },
  oncreate(vnode) {
    document.addEventListener("keydown", vnode.state.onKeyDown);
  },
  onremove(vnode) {
    document.removeEventListener("keydown", vnode.state.onKeyDown);
  },
  onupdate(vnode) {
    const { catalog, state } = vnode.attrs;
    // Only sync hash and render canvas if selections, bodyType, or custom image changed
    const currentSelections = JSON.stringify(state.selections);
    const currentBodyType = state.bodyType;
    const currentCustomImage = state.customUploadedImage;
    const currentCustomZPos = state.customImageZPos;
    const currentHistorySnapshot = createEditSnapshot(state);

    if (!vnode.state.historyReady) {
      if (state.previewBootstrapRenderDone) {
        vnode.state.historyReady = true;
        vnode.state.historySnapshot = currentHistorySnapshot;
      }
    } else if (
      !snapshotsEqual(vnode.state.historySnapshot, currentHistorySnapshot)
    ) {
      vnode.state.undoStack.push(vnode.state.historySnapshot);
      vnode.state.redoStack = [];
      vnode.state.historySnapshot = currentHistorySnapshot;
    }

    if (
      currentSelections !== vnode.state.prevSelections ||
      currentBodyType !== vnode.state.prevBodyType ||
      currentCustomImage !== vnode.state.prevCustomImage ||
      currentCustomZPos !== vnode.state.prevCustomZPos
    ) {
      syncSelectionsToHash(catalog, state);
      savePersistentCharacterHash(getHash());
      if (window.canvasRenderer) {
        // Render to offscreen canvas (async)
        renderCharacter(catalog, state, state.selections, state.bodyType).then(
          () => {
            // Trigger redraw to update preview canvas after offscreen render completes
            m.redraw();
          },
        );
      }

      // Update tracked state
      vnode.state.prevSelections = currentSelections;
      vnode.state.prevBodyType = currentBodyType;
      vnode.state.prevCustomImage = currentCustomImage;
      vnode.state.prevCustomZPos = currentCustomZPos;
    }
  },
  view(vnode) {
    const { state, models } = vnode.attrs;
    return m("div", [
      m(Download, { createModel: models.createDownloadModel }),
      m(FiltersPanel, {
        // Models are meant to be created lazily when the leaf components need it
        createSearchControlModel: models.createSearchControlModel,
        createLicenseFiltersModel: models.createLicenseFiltersModel,
        createAnimationFiltersModel: models.createAnimationFiltersModel,
        createCurrentSelectionsModel: models.createCurrentSelectionsModel,
        createCategoryTreeModel: models.createCategoryTreeModel,
      }),
      m(Credits, { createModel: models.createCreditsModel }),
      m(AdvancedTools, { state }),
    ]);
  },
};
