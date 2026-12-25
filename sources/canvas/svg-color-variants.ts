type SvgColorPatches = [locationIndex: number, color: string][];
type SvgColorSource = [path: string, locations: string[]];

type SvgColorVariantMap = {
  sources: SvgColorSource[];
  aliases: Record<string, [sourceIndex: number, patches: SvgColorPatches]>;
};

const svgColorVariantLoaders = import.meta.glob<SvgColorVariantMap>(
  "./svg-color-variants/*.json",
  { import: "default" },
);
const loadedMaps = new Map<string, Promise<SvgColorVariantMap>>();

const COLOR_PROPERTIES = new Set([
  "fill",
  "stroke",
  "color",
  "stop-color",
  "flood-color",
  "lighting-color",
  "solid-color",
  "viewport-fill",
  "background-color",
  "border-color",
  "outline-color",
  "text-decoration-color",
  "column-rule-color",
  "caret-color",
  "accent-color",
]);
const NON_COLOR_VALUES = new Set([
  "none",
  "transparent",
  "currentcolor",
  "inherit",
  "initial",
  "unset",
  "revert",
  "context-fill",
  "context-stroke",
]);
const CSS_COLOR_PATTERN = new RegExp(
  `(${[...COLOR_PROPERTIES].sort((a, b) => b.length - a.length).join("|")})(\\s*:\\s*)([^;}]+)`,
  "gi",
);

function isColorValue(value: string): boolean {
  const trimmed = value.trim().toLowerCase();
  return (
    trimmed !== "" &&
    !NON_COLOR_VALUES.has(trimmed) &&
    !trimmed.startsWith("url(") &&
    !trimmed.startsWith("var(") &&
    !trimmed.startsWith("env(")
  );
}

function preserveWhitespace(value: string, replacement: string): string {
  const leading = /^\s*/.exec(value)?.[0] ?? "";
  const trailing = /\s*$/.exec(value)?.[0] ?? "";
  return `${leading}${replacement}${trailing}`;
}

function rewriteStyleDeclarations(
  style: string,
  elementPath: string,
  replacements: Map<string, string>,
  applied: Set<string>,
): string {
  return style
    .split(";")
    .map((declaration, index) => {
      const colon = declaration.indexOf(":");
      if (colon < 0) return declaration;
      const property = declaration.slice(0, colon).trim().toLowerCase();
      const value = declaration.slice(colon + 1);
      if (!COLOR_PROPERTIES.has(property) || !isColorValue(value)) {
        return declaration;
      }
      const location = `${elementPath}/@style/declaration[${index}]`;
      const replacement = replacements.get(location);
      if (replacement === undefined) return declaration;
      if (applied.has(location)) {
        throw new Error(`Duplicate SVG color patch at ${location}`);
      }
      applied.add(location);
      return `${declaration.slice(0, colon + 1)}${preserveWhitespace(value, replacement)}`;
    })
    .join(";");
}

function rewriteStylesheet(
  stylesheet: string,
  elementPath: string,
  replacements: Map<string, string>,
  applied: Set<string>,
): string {
  let colorIndex = 0;
  return stylesheet.replace(
    CSS_COLOR_PATTERN,
    (match, property: string, separator: string, value: string) => {
      const location = `${elementPath}/css[${colorIndex++}]`;
      const replacement = replacements.get(location);
      if (replacement === undefined || !isColorValue(value)) return match;
      if (applied.has(location)) {
        throw new Error(`Duplicate SVG color patch at ${location}`);
      }
      applied.add(location);
      return `${property}${separator}${preserveWhitespace(value, replacement)}`;
    },
  );
}

/** Replaces only the recorded SVG color locations, leaving all other artwork untouched. */
export function applySvgColorPatches(
  svg: string,
  locations: readonly string[],
  patches: readonly (readonly [number, string])[],
): string {
  const replacements = new Map<string, string>();
  for (const [locationIndex, color] of patches) {
    const location = locations[locationIndex];
    if (!location || replacements.has(location)) {
      throw new Error(`Invalid SVG color patch location: ${locationIndex}`);
    }
    replacements.set(location, color);
  }
  if (replacements.size === 0) return svg;

  const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
  if (doc.documentElement.localName.toLowerCase() !== "svg") {
    throw new Error("Color-variant source is not a valid SVG document");
  }

  const applied = new Set<string>();
  const walk = (element: Element, elementPath: string): void => {
    for (const attribute of Array.from(element.attributes)) {
      const property = attribute.localName.toLowerCase();
      if (COLOR_PROPERTIES.has(property) && isColorValue(attribute.value)) {
        const location = `${elementPath}/@${property}`;
        const replacement = replacements.get(location);
        if (replacement !== undefined) {
          if (applied.has(location)) {
            throw new Error(`Duplicate SVG color patch at ${location}`);
          }
          applied.add(location);
          element.setAttribute(attribute.name, replacement);
        }
      } else if (property === "style") {
        element.setAttribute(
          attribute.name,
          rewriteStyleDeclarations(
            attribute.value,
            elementPath,
            replacements,
            applied,
          ),
        );
      }
    }

    if (element.localName.toLowerCase() === "style" && element.textContent) {
      element.textContent = rewriteStylesheet(
        element.textContent,
        elementPath,
        replacements,
        applied,
      );
    }

    const childCounts = new Map<string, number>();
    for (const child of Array.from(element.children)) {
      const childName = child.localName.toLowerCase();
      const childIndex = (childCounts.get(childName) ?? 0) + 1;
      childCounts.set(childName, childIndex);
      walk(child, `${elementPath}/${childName}[${childIndex}]`);
    }
  };

  walk(
    doc.documentElement,
    `/${doc.documentElement.localName.toLowerCase()}[1]`,
  );
  if (applied.size !== replacements.size) {
    const missing = [...replacements.keys()].filter((key) => !applied.has(key));
    throw new Error(
      `SVG color patches did not match source locations: ${missing.join(", ")}`,
    );
  }
  return new XMLSerializer().serializeToString(doc);
}

export type ResolvedSvgColorVariant =
  { kind: "url"; src: string } | { kind: "svg"; contents: string };

function getRelativeSpritesheetPath(src: string): string | null {
  const pathname = new URL(src, document.baseURI).pathname;
  const marker = "/spritesheets/";
  const markerIndex = pathname.lastIndexOf(marker);
  if (markerIndex < 0) return null;
  const relativePath = decodeURIComponent(
    pathname.slice(markerIndex + marker.length),
  );
  return relativePath.toLowerCase().endsWith(".svg") ? relativePath : null;
}

async function loadMap(category: string): Promise<SvgColorVariantMap | null> {
  const loader =
    svgColorVariantLoaders[`./svg-color-variants/${category}.json`];
  if (!loader) return null;
  const mapPromise = loadedMaps.get(category);
  if (!mapPromise) {
    const newMapPromise = loader();
    loadedMaps.set(category, newMapPromise);
    return newMapPromise;
  }
  return mapPromise;
}

/** Resolves removed color-only SVG files to their retained source and color patches. */
export async function resolveSvgColorVariant(
  src: string,
): Promise<ResolvedSvgColorVariant | null> {
  const relativePath = getRelativeSpritesheetPath(src);
  if (!relativePath) return null;
  const category = relativePath.split("/")[0];
  const map = await loadMap(category);
  if (!map) return null;
  const alias = map.aliases[relativePath];
  if (!alias) return null;

  const [sourceIndex, patches] = alias;
  const source = map.sources[sourceIndex];
  if (!source) {
    throw new Error(
      `Missing SVG color source ${sourceIndex} for ${relativePath}`,
    );
  }
  const requestedUrl = new URL(src, document.baseURI);
  const markerIndex = requestedUrl.pathname.lastIndexOf("/spritesheets/");
  const spritesheetsPrefix = requestedUrl.pathname.slice(
    0,
    markerIndex + "/spritesheets/".length,
  );
  const sourceUrl = new URL(
    `${spritesheetsPrefix}${source[0]}`,
    requestedUrl.origin,
  ).href;
  if (patches.length === 0) return { kind: "url", src: sourceUrl };

  const response = await fetch(sourceUrl);
  if (!response.ok) {
    throw new Error(
      `Failed to fetch SVG color source ${sourceUrl}: ${response.status} ${response.statusText}`,
    );
  }
  const contents = applySvgColorPatches(
    await response.text(),
    source[1],
    patches,
  );
  return { kind: "svg", contents };
}
