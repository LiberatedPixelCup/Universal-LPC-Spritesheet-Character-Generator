import {
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";

type ColorChange = {
  location: string;
  property: string;
  base_color: string;
  variant_color: string;
};

type AnalysisGroup = {
  base: string;
  files: string[];
  color_changes: {
    file: string;
    changes: ColorChange[] | { error: string };
  }[];
};

type AnalysisReport = {
  total_svg_files: number;
  analyzed_files: number;
  failed_files: number;
  equivalent_groups_count: number;
  files_in_equivalent_groups: number;
  potential_reduction: number;
  groups: AnalysisGroup[];
};

type Source = [path: string, locations: string[]];
type Patch = [locationIndex: number, color: string];
type VariantMap = {
  sources: Source[];
  aliases: Record<string, [sourceIndex: number, patches: Patch[]]>;
};

const root = process.cwd();
const spritesheetsRoot = path.join(root, "spritesheets");
const analysisPath = path.join(root, "svg_analyser_result.json");
const outputRoot = path.join(root, "sources", "canvas", "svg-color-variants");
const allowedColorProperties = new Set([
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

function assertSafeRelativePath(relativePath: string): void {
  if (
    !relativePath ||
    relativePath.includes("\\") ||
    path.posix.isAbsolute(relativePath) ||
    relativePath.split("/").some((part) => part === "." || part === "..")
  ) {
    throw new Error(`Unsafe path in SVG analysis report: ${relativePath}`);
  }
}

function resolveSprite(relativePath: string): string {
  assertSafeRelativePath(relativePath);
  const resolved = path.resolve(spritesheetsRoot, ...relativePath.split("/"));
  if (!resolved.startsWith(`${spritesheetsRoot}${path.sep}`)) {
    throw new Error(`SVG path escapes spritesheets/: ${relativePath}`);
  }
  return resolved;
}

function countSvgFiles(directory: string): number {
  let count = 0;
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const entryPath = path.join(directory, entry.name);
    if (entry.isDirectory()) count += countSvgFiles(entryPath);
    else if (entry.isFile() && entry.name.toLowerCase().endsWith(".svg")) {
      count++;
    }
  }
  return count;
}

function makeMaps(report: AnalysisReport): {
  maps: Map<string, VariantMap>;
  aliasesToDelete: string[];
} {
  if (
    report.failed_files !== 0 ||
    report.analyzed_files !== report.total_svg_files ||
    report.equivalent_groups_count !== report.groups.length
  ) {
    throw new Error(
      "SVG analysis report is incomplete or internally inconsistent",
    );
  }

  const maps = new Map<string, VariantMap>();
  const aliasesToDelete: string[] = [];
  const seenAliases = new Set<string>();
  const retainedSources = new Set(report.groups.map((group) => group.base));

  for (const group of report.groups) {
    assertSafeRelativePath(group.base);
    if (!group.files.includes(group.base) || group.files.length < 2) {
      throw new Error(`Invalid equivalent SVG group for ${group.base}`);
    }
    if (!statSync(resolveSprite(group.base)).isFile()) {
      throw new Error(`Missing retained SVG source: ${group.base}`);
    }

    const changesByFile = new Map(
      group.color_changes.map(({ file, changes }) => [file, changes]),
    );
    const aliases = group.files.filter((file) => file !== group.base);
    if (changesByFile.size !== aliases.length) {
      throw new Error(`Color comparison is incomplete for ${group.base}`);
    }

    const locations: string[] = [];
    const locationIndexes = new Map<string, number>();
    const parsedChanges = new Map<string, ColorChange[]>();
    for (const alias of aliases) {
      assertSafeRelativePath(alias);
      if (seenAliases.has(alias) || retainedSources.has(alias)) {
        throw new Error(`SVG path is mapped more than once: ${alias}`);
      }
      if (!statSync(resolveSprite(alias)).isFile()) {
        throw new Error(`Missing redundant SVG candidate: ${alias}`);
      }
      seenAliases.add(alias);

      const changes = changesByFile.get(alias);
      if (!changes || !Array.isArray(changes)) {
        throw new Error(`Invalid color comparison for ${alias}`);
      }
      const uniqueChanges = new Map<string, ColorChange>();
      for (const change of changes) {
        if (
          !allowedColorProperties.has(change.property) ||
          !change.location ||
          !change.base_color ||
          !change.variant_color ||
          change.base_color === change.variant_color
        ) {
          throw new Error(`Invalid SVG color change in ${alias}`);
        }
        const existing = uniqueChanges.get(change.location);
        if (existing && existing.variant_color !== change.variant_color) {
          throw new Error(`Conflicting SVG color changes in ${alias}`);
        }
        uniqueChanges.set(change.location, change);
        if (!locationIndexes.has(change.location)) {
          locationIndexes.set(change.location, locations.length);
          locations.push(change.location);
        }
      }
      parsedChanges.set(alias, [...uniqueChanges.values()]);
    }

    const aliasesByCategory = new Map<string, string[]>();
    for (const alias of aliases) {
      const category = alias.split("/")[0];
      const categoryAliases = aliasesByCategory.get(category) ?? [];
      categoryAliases.push(alias);
      aliasesByCategory.set(category, categoryAliases);
    }

    for (const [category, categoryAliases] of aliasesByCategory) {
      let map = maps.get(category);
      if (!map) {
        map = { sources: [], aliases: {} };
        maps.set(category, map);
      }
      const sourceIndex = map.sources.push([group.base, locations]) - 1;
      for (const alias of categoryAliases) {
        const patches = parsedChanges
          .get(alias)!
          .map((change) => [
            locationIndexes.get(change.location)!,
            change.variant_color,
          ]) as Patch[];
        map.aliases[alias] = [sourceIndex, patches];
        aliasesToDelete.push(alias);
      }
    }
  }

  if (
    aliasesToDelete.length !== report.potential_reduction ||
    aliasesToDelete.length !==
      report.files_in_equivalent_groups - report.equivalent_groups_count
  ) {
    throw new Error(
      "Candidate deletion count does not match the analysis summary",
    );
  }
  if (countSvgFiles(spritesheetsRoot) !== report.total_svg_files) {
    throw new Error("SVG inventory changed since the analysis was generated");
  }

  return { maps, aliasesToDelete };
}

function main(): void {
  const apply = process.argv.includes("--apply");
  const writeMaps = apply || process.argv.includes("--write-maps");
  const report = JSON.parse(
    readFileSync(analysisPath, "utf8"),
  ) as AnalysisReport;
  const { maps, aliasesToDelete } = makeMaps(report);
  const output = [...maps.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([category, map]) => {
      const orderedMap = {
        sources: map.sources,
        aliases: Object.fromEntries(
          Object.entries(map.aliases).sort(([a], [b]) => a.localeCompare(b)),
        ),
      };
      return {
        category,
        contents: JSON.stringify(orderedMap),
      };
    });
  const bytes = output.reduce(
    (total, file) => total + Buffer.byteLength(file.contents),
    0,
  );

  if (writeMaps) {
    mkdirSync(outputRoot, { recursive: true });
    for (const file of output) {
      writeFileSync(
        path.join(outputRoot, `${file.category}.json`),
        file.contents,
      );
    }
  }
  if (apply) {
    for (const alias of aliasesToDelete) {
      unlinkSync(resolveSprite(alias));
    }
  }

  process.stdout.write(
    `${apply ? "Applied" : "Dry run"}: ${aliasesToDelete.length} SVGs ${
      apply ? "removed" : "would be removed"
    }, ${report.total_svg_files - aliasesToDelete.length} retained; ${
      output.length
    } color maps (${bytes.toLocaleString()} bytes).\n`,
  );
  if (!apply) {
    process.stdout.write(
      writeMaps
        ? "Maps written; pass --apply to remove these SVG files.\n"
        : "Pass --write-maps to write maps, or --apply to write maps and remove these SVG files.\n",
    );
  }
}

main();
