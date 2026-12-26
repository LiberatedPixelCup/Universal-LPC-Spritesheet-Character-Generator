// Palette utilities
import { ok, err, type Result } from "neverthrow";
import { getSelectionGroup, type Selections, type State } from "./state.ts";
import {
  type CatalogReader,
  type ItemLite,
  type LoadError,
  type PaletteMaterialMeta,
  type PaletteMetadata,
  type PaletteRecolor,
} from "./catalog.ts";

/** Local helpers — collapse `Result<T, _>` into `T | null` for ergonomics. */
function liteOrNull(catalog: CatalogReader, itemId: string): ItemLite | null {
  return catalog.getItemLite(itemId).unwrapOr(null);
}
function paletteMetaOrNull(catalog: CatalogReader): PaletteMetadata | null {
  return catalog.getPaletteMetadata().unwrapOr(null);
}

/**
 * Why `fixMissingRecolor` couldn't produce a recolor. `LoadError` reflects a
 * real fetch failure; the other two are domain outcomes a caller might want
 * to handle differently from a load error.
 */
export type RecolorFixError =
  | LoadError
  | { kind: "no-palette-for-type"; typeName: string | null }
  | { kind: "no-matching-variant"; recolor: string };

export const CUSTOM_COLOR_PREFIX = "custom-";
// Avoid clipping vivid highlights to white, which would erase their hue.
const MAX_CUSTOM_PALETTE_LIGHTNESS = 0.95;

export function isCustomColorKey(value: string): boolean {
  return /^custom-[\da-f]{6}$/i.test(value);
}

export function customColorKey(value: string): string | null {
  return /^#[\da-f]{6}$/i.test(value)
    ? `${CUSTOM_COLOR_PREFIX}${value.slice(1).toLowerCase()}`
    : null;
}

function hexToHsl(hex: string): [number, number, number] | null {
  if (!/^#[\da-f]{6}$/i.test(hex)) return null;
  const red = parseInt(hex.slice(1, 3), 16) / 255;
  const green = parseInt(hex.slice(3, 5), 16) / 255;
  const blue = parseInt(hex.slice(5, 7), 16) / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  const delta = max - min;
  if (delta === 0) return [0, 0, lightness];

  const saturation = delta / (1 - Math.abs(2 * lightness - 1));
  let hue =
    max === red
      ? ((green - blue) / delta) % 6
      : max === green
        ? (blue - red) / delta + 2
        : (red - green) / delta + 4;
  hue = (((hue * 60) % 360) + 360) % 360;
  return [hue, saturation, lightness];
}

function hslToHex(hue: number, saturation: number, lightness: number): string {
  const chroma = (1 - Math.abs(2 * lightness - 1)) * saturation;
  const section = hue / 60;
  const secondary = chroma * (1 - Math.abs((section % 2) - 1));
  const [red, green, blue] =
    section < 1
      ? [chroma, secondary, 0]
      : section < 2
        ? [secondary, chroma, 0]
        : section < 3
          ? [0, chroma, secondary]
          : section < 4
            ? [0, secondary, chroma]
            : section < 5
              ? [secondary, 0, chroma]
              : [chroma, 0, secondary];
  const offset = lightness - chroma / 2;
  return `#${[red, green, blue]
    .map((channel) =>
      Math.round((channel + offset) * 255)
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

export function createCustomPalette(
  baseColors: string[],
  customColor: string,
): string[] {
  const target = hexToHsl(customColor);
  const anchorIndex = Math.floor((baseColors.length - 1) / 2);
  const parsedBaseColors = baseColors.map(hexToHsl);
  const anchor = parsedBaseColors[anchorIndex];
  if (!target || !anchor) return [];

  if (target[2] === 0) return baseColors.map(() => "#000000");

  const lightnesses = parsedBaseColors.map((color) => color?.[2] ?? anchor[2]);
  const darkest = Math.min(...lightnesses);
  const brightest = Math.max(...lightnesses);
  const desiredScale = anchor[2] === 0 ? 1 : target[2] / anchor[2];

  return parsedBaseColors.map((source, index) => {
    if (!source) return baseColors[index];
    const difference = source[2] - anchor[2];
    let scale = desiredScale;
    if (difference < 0 && darkest < anchor[2]) {
      scale = Math.min(scale, target[2] / (anchor[2] - darkest));
    } else if (difference > 0 && brightest > anchor[2]) {
      scale = Math.min(
        scale,
        (MAX_CUSTOM_PALETTE_LIGHTNESS - target[2]) / (brightest - anchor[2]),
      );
    }
    const lightness = target[2] + difference * Math.max(0, scale);
    const clampedLightness = Math.max(0, Math.min(1, lightness));
    return hslToHex(target[0], target[1], clampedLightness);
  });
}

/**
 * Ensure the recolor exists in the asset's palette. If not, parse the recolor
 * key (`material.version.color`) and try to match the trailing color against
 * the asset's available variants. Returns err when no compatible variant
 * exists, distinguishing load failure from domain "no match" outcomes.
 */
export function fixMissingRecolor(
  catalog: CatalogReader,
  itemId: string,
  recolor: string,
  typeName: string | null = null,
): Result<string, RecolorFixError> {
  const metaResult = catalog.getItemLite(itemId);
  if (metaResult.isErr()) return err(metaResult.error);
  const meta = metaResult.value;

  const palette = meta.recolors.find((r) => r.type_name === typeName);
  if (!palette) return err({ kind: "no-palette-for-type", typeName });

  if (isCustomColorKey(recolor)) {
    return ok(recolor.toLowerCase());
  }

  // Recolor exists on this asset?
  if (palette.variants?.includes(recolor)) {
    return ok(recolor);
  }

  // Get material from palette metadata
  const materialMeta =
    paletteMetaOrNull(catalog)?.materials?.[palette.material];
  const [, , parsedRecolor] = parseRecolorKey(catalog, recolor, materialMeta);

  // See if recolor is non-standard for the current asset
  for (const variant of palette.variants ?? []) {
    const parts = variant.split(".");
    if (parts.length > 1 && parts.includes(parsedRecolor ?? recolor)) {
      return ok(variant);
    } else if (parsedRecolor === variant) {
      return ok(variant);
    }
  }
  return err({ kind: "no-matching-variant", recolor });
}

/**
 * Build the recolor map for an item across the current selections — keyed by
 * `type_name`, valued by recolor variant. Returns null when no recolors apply.
 */
export function getMultiRecolors(
  catalog: CatalogReader,
  itemId: string,
  selections: Selections,
  matchBodyColorEnabled: boolean = true,
): Record<string, string> | null {
  const meta = liteOrNull(catalog, itemId);
  if (!meta) return null;
  const types: string[] = [meta.type_name];
  for (const recolor of meta.recolors) {
    if (recolor.type_name && !types.includes(recolor.type_name)) {
      types.push(recolor.type_name);
    }
  }

  const recolors: Record<string, string> = {};
  for (const [, selection] of Object.entries(selections)) {
    const subMeta = liteOrNull(catalog, selection.itemId);
    const typeName =
      (selection.subId !== null && selection.subId !== undefined
        ? subMeta?.recolors?.[selection.subId]?.type_name
        : undefined) ??
      subMeta?.type_name ??
      meta.type_name;
    if (
      !subMeta ||
      !subMeta.type_name ||
      !types.includes(typeName) ||
      !subMeta.recolors.length
    )
      continue;

    const verifiedRecolor = fixMissingRecolor(
      catalog,
      itemId,
      selection.recolor ?? "",
      !selection.subId ? null : typeName,
    ).unwrapOr(null);
    if (verifiedRecolor) {
      if (selection.subId) {
        recolors[typeName] = verifiedRecolor;
      } else if (selection.recolor) {
        recolors[subMeta.type_name] = verifiedRecolor;
      }
    }
  }

  // If body color, force match body color
  if (meta.matchBodyColor && matchBodyColorEnabled) {
    const bodyColor = getBodyColor(catalog, itemId, selections).unwrapOr(null);
    if (bodyColor) recolors[meta.type_name] = bodyColor;
  }

  return Object.keys(recolors).length > 0 ? recolors : null;
}

/** Why `getBodyColor` couldn't produce a color. */
export type BodyColorError =
  | LoadError
  | { kind: "match-body-color-disabled" }
  | { kind: "no-body-colored-selection" };

/** Find body color from selections when match body color is enabled on an item. */
export function getBodyColor(
  catalog: CatalogReader,
  itemId: string,
  selections: Selections,
): Result<string, BodyColorError> {
  const metaResult = catalog.getItemLite(itemId);
  if (metaResult.isErr()) return err(metaResult.error);
  const meta = metaResult.value;

  if (!meta.matchBodyColor) return err({ kind: "match-body-color-disabled" });

  for (const [, selection] of Object.entries(selections)) {
    const subMeta = liteOrNull(catalog, selection.itemId);
    if (subMeta && subMeta.matchBodyColor && selection.recolor) {
      return ok(selection.recolor);
    }
  }
  return err({ kind: "no-body-colored-selection" });
}

/** Why `getBasePalette` / `getTargetPalette` couldn't produce a palette. */
export type PaletteLookupError =
  | { kind: "material-not-found"; material: string }
  | {
      kind: "colors-not-found";
      material: string;
      version: string | undefined;
      recolor: string;
    };

/**
 * Resolve the base palette colors for a material. Returns `[version, recolor,
 * colors]`, err when the material is unknown (also logs to console).
 */
export function getBasePalette(
  catalog: CatalogReader,
  material: string,
  base: string | null = null,
  source: string[] | null = null,
): Result<[string, string, string[]], PaletteLookupError> {
  const materialMeta = paletteMetaOrNull(catalog)?.materials?.[material];
  if (!materialMeta) {
    console.error(`Palettes for ${material} not found`);
    return err({ kind: "material-not-found", material });
  }

  // If source provided, use it directly for the color array
  if (source !== null) {
    return ok([materialMeta.default, base ?? materialMeta.base, source]);
  }

  // Determine base variant
  const [version, recolor] = base
    ? base.split(".")
    : [materialMeta.default, materialMeta.base];
  const colors = materialMeta.palettes[version]?.[recolor];
  return ok([version, recolor, colors]);
}

/** Resolve the target color array for a recolor key. */
export function getTargetPalette(
  catalog: CatalogReader,
  material: string,
  targetColor: string,
): Result<string[], PaletteLookupError> {
  const paletteMeta = paletteMetaOrNull(catalog);
  let materialMeta = paletteMeta?.materials?.[material];
  if (!materialMeta) {
    console.error(`Palettes for ${material} not found`);
    return err({ kind: "material-not-found", material });
  }

  const customMatch = /^custom-([\da-f]{6})$/i.exec(targetColor);
  if (customMatch) {
    const baseColors =
      materialMeta.palettes[materialMeta.default]?.[materialMeta.base];
    if (baseColors) {
      return ok(createCustomPalette(baseColors, `#${customMatch[1]}`));
    }
    console.error(
      `Base palette colors for ${material}.${materialMeta.default}.${materialMeta.base} not found`,
    );
    return err({
      kind: "colors-not-found",
      material,
      version: materialMeta.default,
      recolor: materialMeta.base,
    });
  }

  const [newMat, version, recolor] = parseRecolorKey(
    catalog,
    targetColor,
    materialMeta,
  );
  if (newMat) {
    const newMaterialMeta = paletteMeta?.materials?.[newMat];
    if (newMaterialMeta) {
      material = newMat;
      materialMeta = newMaterialMeta;
    }
  }

  const colors =
    version !== undefined ? materialMeta.palettes[version]?.[recolor] : null;
  if (!colors) {
    console.error(
      `Palette colors for ${material}.${version}.${recolor} not found`,
    );
    return err({ kind: "colors-not-found", material, version, recolor });
  }
  return ok(colors);
}

export type PaletteForItem = {
  material: string;
  version: string;
  source: string;
  colors: string[];
};

/** Why `getPalettesFromMeta` couldn't build a palette config. */
export type PalettesFromMetaError = { kind: "no-recolors-on-item" };

/** Build the palette configuration from an item's meta, keyed by `type_name`. */
export function getPalettesFromMeta(
  catalog: CatalogReader,
  meta: ItemLite | null,
): Result<Record<string, PaletteForItem>, PalettesFromMetaError> {
  if (!meta || !meta.recolors) return err({ kind: "no-recolors-on-item" });

  const sources: Record<string, PaletteForItem> = {};
  for (const palette of meta.recolors) {
    // `getBasePalette` errs when the material is unknown; preserve the legacy
    // crash-on-null destructure rather than silently masking that bug.
    const [version, source, colors] = getBasePalette(
      catalog,
      palette.material,
      palette.base ?? null,
      palette.source ?? null,
    )._unsafeUnwrap();
    sources[palette.type_name ?? meta.type_name] = {
      material: palette.material,
      version: version || (palette.default ?? ""),
      source,
      colors,
    };
  }
  return ok(sources);
}

export type PaletteOption = {
  idx: number;
  label: string | undefined;
  default: string | undefined;
  material: string;
  type_name: string | null;
  matchBodyColor: boolean;
  versions: string[];
  selectionColor: string | null;
  sourceColors: string[] | null;
  colors: string[] | null;
};

export const CUSTOM_KEY: string = "source";
export const CUSTOM_VERSION: string = "custom";

/** Palette options + currently-selected colors for the item's selection group. */
export function getPaletteOptions(
  catalog: CatalogReader,
  state: State,
  itemId: string,
  meta: ItemLite,
): [PaletteOption[], Record<string, string>] {
  const selectionGroup = getSelectionGroup(itemId);
  const paletteOptions: PaletteOption[] = [];
  const selectedColors = getMultiRecolors(
    catalog,
    itemId,
    state.selections,
    state.matchBodyColorEnabled,
  );

  if (meta.recolors && meta.recolors.length > 0) {
    meta.recolors.forEach((color, idx) => {
      const subGroup =
        idx !== 0 ? (color.type_name ?? selectionGroup) : selectionGroup;
      const versions = Object.keys(color.palettes ?? {});
      const selectedColor = selectedColors?.[subGroup] ?? null;

      const [material, version, recolor] = parseRecolorKey(
        catalog,
        selectedColor,
        color,
      );

      if (color.source) {
        versions.unshift(`${material}.${CUSTOM_VERSION}`);
      }

      let palette = null;
      if (selectedColor === CUSTOM_KEY || (!selectedColor && color.source)) {
        palette = color.source ?? null;
      } else if (material !== undefined) {
        palette = getTargetPalette(
          catalog,
          material,
          `${version}.${recolor}`,
        ).unwrapOr(null);
      }

      paletteOptions.push({
        idx,
        label: color.label,
        default: color.default,
        material: material ?? color.material,
        type_name: color.type_name ?? null,
        matchBodyColor: color.matchBodyColor ?? false,
        versions,
        selectionColor: selectedColor,
        sourceColors: color.source ?? null,
        colors: palette,
      });
    });
  }
  return [paletteOptions, selectedColors ?? {}];
}

/**
 * Parse a recolor key into `[material, version, recolor]`. Accepts the forms
 * `material.version.recolor`, `material.recolor`, `version.recolor`, or
 * `recolor`; falls back to the supplied palette's `material` / `default` when
 * those segments are absent.
 */
export function parseRecolorKey(
  catalog: CatalogReader,
  recolorKey: string | null,
  palette: PaletteRecolor | PaletteMaterialMeta | undefined,
): [string | undefined, string | undefined, string] {
  if (!recolorKey) recolorKey = palette?.base ?? "";
  const [recolor, parsedVersion, parsedMaterial] = recolorKey
    .split(".")
    .reverse() as [string, string | undefined, string | undefined];
  let version = parsedVersion;
  let material = parsedMaterial;

  // Material (e.g. body, metal, cloth)
  if (!material) {
    // Maybe `version` is actually the material name
    if (version && paletteMetaOrNull(catalog)?.materials?.[version]) {
      material = version;
      version = undefined;
    } else {
      material = (palette as PaletteRecolor | undefined)?.material;
    }
  }

  // Version (e.g. ulpc, lpcr)
  if (!version) {
    version = palette?.default;
  }
  return [material, version, recolor];
}

/**
 * Compile Palette Key for Recolor Modal
 */
export function compilePaletteKey(
  material: string,
  version: string,
  palette: string,
  opt: PaletteOption,
): string {
  if (version === CUSTOM_VERSION) {
    return CUSTOM_KEY;
  }

  let key = material !== opt.material ? material + "." : "";

  if (version !== opt.default) {
    key += version + ".";
  }

  return key + palette;
}
