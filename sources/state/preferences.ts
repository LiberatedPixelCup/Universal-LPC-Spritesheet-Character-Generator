import { ANIMATIONS } from "./constants.ts";
import { getHashParamsFromString } from "./hash.ts";
import type { State } from "./state.ts";

const PREFERENCES_STORAGE_KEY = "lpc-preferences";
const CHARACTER_HASH_STORAGE_KEY = "lpc-character-hash";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function mergeBooleanPreferences(
  defaults: Record<string, boolean>,
  stored: unknown,
): Record<string, boolean> {
  if (!isRecord(stored)) return defaults;

  return Object.fromEntries(
    Object.entries(defaults).map(([key, defaultValue]) => [
      key,
      typeof stored[key] === "boolean" ? stored[key] : defaultValue,
    ]),
  );
}

/** Restore user-facing options from the browser's persistent preferences store. */
export function loadPersistentPreferences(state: State): void {
  try {
    const stored = window.localStorage.getItem(PREFERENCES_STORAGE_KEY);
    if (stored === null) return;

    const preferences: unknown = JSON.parse(stored);
    if (!isRecord(preferences)) return;

    if (
      typeof preferences.selectedAnimation === "string" &&
      ANIMATIONS.some(
        (animation) => animation.value === preferences.selectedAnimation,
      )
    ) {
      state.selectedAnimation = preferences.selectedAnimation;
    }

    if (typeof preferences.showTransparencyGrid === "boolean") {
      state.showTransparencyGrid = preferences.showTransparencyGrid;
    }
    if (typeof preferences.applyTransparencyMask === "boolean") {
      state.applyTransparencyMask = preferences.applyTransparencyMask;
    }
    if (typeof preferences.matchBodyColorEnabled === "boolean") {
      state.matchBodyColorEnabled = preferences.matchBodyColorEnabled;
    }
    state.compactDisplay =
      typeof preferences.compactDisplay === "boolean"
        ? preferences.compactDisplay
        : state.compactDisplay;

    state.enabledLicenses = mergeBooleanPreferences(
      state.enabledLicenses,
      preferences.enabledLicenses,
    );
    state.enabledAnimations = mergeBooleanPreferences(
      state.enabledAnimations,
      preferences.enabledAnimations,
    );
  } catch (error) {
    console.error("Could not restore saved application preferences:", error);
  }
}

/** Save user-facing options without including selections or transient state. */
export function savePersistentPreferences(state: State): void {
  const preferences = {
    selectedAnimation: state.selectedAnimation,
    showTransparencyGrid: state.showTransparencyGrid,
    applyTransparencyMask: state.applyTransparencyMask,
    matchBodyColorEnabled: state.matchBodyColorEnabled,
    compactDisplay: state.compactDisplay,
    enabledLicenses: state.enabledLicenses,
    enabledAnimations: state.enabledAnimations,
  };

  try {
    window.localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify(preferences),
    );
  } catch (error) {
    console.error("Could not save application preferences:", error);
  }
}

export function loadPersistentCharacterHash(): string | null {
  try {
    const hash = window.localStorage.getItem(CHARACTER_HASH_STORAGE_KEY);
    if (!hash) return null;
    const params = getHashParamsFromString(hash);
    return Object.keys(params).some(
      (key) => key !== "sex" && key !== "bodyType",
    )
      ? hash
      : null;
  } catch (error) {
    console.error("Could not restore the saved character:", error);
    return null;
  }
}

export function savePersistentCharacterHash(hash: string): void {
  const normalizedHash = hash.replace(/^#/, "");
  if (!normalizedHash) return;

  try {
    window.localStorage.setItem(CHARACTER_HASH_STORAGE_KEY, normalizedHash);
  } catch (error) {
    console.error("Could not save the current character:", error);
  }
}
