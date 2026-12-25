
import hashlib
import json
import re
import sys
import time
import xml.etree.ElementTree as ET
from collections import defaultdict
from pathlib import Path

COLOR_PROPERTIES = {
    "fill", "stroke", "color", "stop-color", "flood-color",
    "lighting-color", "solid-color", "viewport-fill",
    "background-color", "border-color", "outline-color",
    "text-decoration-color", "column-rule-color",
    "caret-color", "accent-color",
}

COLOR_TOKEN = "__SVG_COLOR__"

NON_COLOR_VALUES = {
    "none", "transparent", "currentcolor", "inherit",
    "initial", "unset", "revert", "context-fill",
    "context-stroke",
}

CSS_COLOR_PATTERN = re.compile(
    r"(?P<property>" +
    "|".join(re.escape(p) for p in sorted(COLOR_PROPERTIES, key=len, reverse=True)) +
    r")(?P<colon>\s*:\s*)(?P<value>[^;}]+)",
    re.IGNORECASE
)


def local_name(name):
    return name.split("}")[-1].lower()


def normalize_color_value(value):
    value = value.strip()
    lowered = value.lower()

    if lowered in NON_COLOR_VALUES:
        return value

    if lowered.startswith(("url(", "var(", "env(")):
        return value

    important = ""
    if re.search(r"\s*!important\s*$", value, re.I):
        value = re.sub(r"\s*!important\s*$", "", value, flags=re.I)
        important = " !important"

    return COLOR_TOKEN + important


def normalize_style_declarations(style):
    declarations = []

    for declaration in style.split(";"):
        if not declaration.strip():
            continue

        if ":" not in declaration:
            declarations.append(declaration.strip())
            continue

        prop, value = declaration.split(":", 1)
        prop_name = prop.strip().lower()

        if prop_name in COLOR_PROPERTIES:
            value = normalize_color_value(value)
        else:
            value = value.strip()

        declarations.append(f"{prop.strip()}:{value}")

    return ";".join(declarations)


def normalize_stylesheet(css):
    def replace(match):
        value = normalize_color_value(match.group("value"))
        return (
            match.group("property")
            + match.group("colon")
            + value
        )

    return CSS_COLOR_PATTERN.sub(replace, css)


def collect_colors(root):
    """
    Extrai cores preservando sua localização no SVG.
    A ordem de extração é mantida para comparar os arquivos.
    """
    colors = []

    def add(location, prop, value):
        value = value.strip()

        if not value:
            return

        if value.lower() in NON_COLOR_VALUES:
            return

        if value.lower().startswith(("url(", "var(", "env(")):
            return

        colors.append({
            "location": location,
            "property": prop,
            "value": value,
        })

    def inspect_style(style, location):
        for index, declaration in enumerate(style.split(";")):
            if ":" not in declaration:
                continue

            prop, value = declaration.split(":", 1)
            prop = prop.strip().lower()

            if prop in COLOR_PROPERTIES:
                add(f"{location}/declaration[{index}]", prop, value)

    def inspect_stylesheet(css, location):
        for index, match in enumerate(CSS_COLOR_PATTERN.finditer(css)):
            add(
                f"{location}/css[{index}]",
                match.group("property").lower(),
                match.group("value"),
            )

    def walk(element, location):
        tag = local_name(element.tag)

        for attr, value in element.attrib.items():
            prop = local_name(attr)

            if prop in COLOR_PROPERTIES:
                add(f"{location}/@{prop}", prop, value)

            elif prop == "style":
                inspect_style(value, f"{location}/@style")

        if tag == "style" and element.text:
            inspect_stylesheet(element.text, location)

        child_counts = defaultdict(int)

        for child in element:
            child_tag = local_name(child.tag)
            child_counts[child_tag] += 1

            child_location = (
                f"{location}/{child_tag}[{child_counts[child_tag]}]"
            )

            walk(child, child_location)

    root_tag = local_name(root.tag)
    walk(root, f"/{root_tag}[1]")

    return colors


def normalize_element(element):
    normalized_attributes = {}

    for name, value in element.attrib.items():
        prop = local_name(name)

        if prop in COLOR_PROPERTIES:
            value = normalize_color_value(value)

        elif prop == "style":
            value = normalize_style_declarations(value)

        normalized_attributes[name] = value

    element.attrib.clear()
    element.attrib.update(
        sorted(normalized_attributes.items(), key=lambda item: item[0])
    )

    if local_name(element.tag) == "style" and element.text:
        element.text = normalize_stylesheet(element.text)

    for child in element:
        normalize_element(child)


def svg_fingerprint(path):
    try:
        tree = ET.parse(path)
        root = tree.getroot()

        # Extrai as cores antes de removê-las da comparação.
        colors = collect_colors(root)

        normalize_element(root)

        normalized = ET.tostring(
            root,
            encoding="utf-8",
            method="xml",
        )

        fingerprint = hashlib.sha256(normalized).hexdigest()

        return fingerprint, colors, None

    except (ET.ParseError, OSError, ValueError) as exc:
        return None, None, str(exc)


def compare_colors(base_colors, variant_colors):
    """
    Compara as cores por localização e propriedade.
    Retorna somente as cores que realmente mudaram.
    """
    changes = []

    if len(base_colors) != len(variant_colors):
        return {
            "error": "Quantidade de ocorrências de cores diferente",
            "base_count": len(base_colors),
            "variant_count": len(variant_colors),
        }

    for base, variant in zip(base_colors, variant_colors):
        if (
            base["location"] != variant["location"]
            or base["property"] != variant["property"]
        ):
            return {
                "error": "Posições das cores não correspondem",
                "base_location": base["location"],
                "variant_location": variant["location"],
            }

        if base["value"] != variant["value"]:
            changes.append({
                "location": base["location"],
                "property": base["property"],
                "base_color": base["value"],
                "variant_color": variant["value"],
            })

    return changes


def main():
    script_dir = Path(__file__).resolve().parent

    if len(sys.argv) > 1:
        spritesheets_dir = Path(sys.argv[1]).expanduser().resolve()
    else:
        spritesheets_dir = script_dir / "spritesheets"

    output_file = script_dir / "svg_analyser_result.json"

    if not spritesheets_dir.is_dir():
        print(f"Erro: pasta não encontrada: {spritesheets_dir}")
        sys.exit(1)

    print(f"Pasta analisada: {spritesheets_dir}")
    print("Procurando arquivos SVG...")

    svg_files = sorted(
        path for path in spritesheets_dir.rglob("*")
        if path.is_file() and path.suffix.lower() == ".svg"
    )

    total = len(svg_files)
    print(f"Encontrados {total:,} arquivos SVG.")
    print("Iniciando análise...\n")

    groups = defaultdict(list)
    errors = []

    start_time = time.time()

    for index, path in enumerate(svg_files, 1):
        fingerprint, colors, error = svg_fingerprint(path)

        relative_path = path.relative_to(
            spritesheets_dir
        ).as_posix()

        if error:
            errors.append({
                "file": relative_path,
                "error": error,
            })
        else:
            groups[fingerprint].append({
                "file": relative_path,
                "colors": colors,
            })

        if index % 500 == 0 or index == total:
            elapsed = time.time() - start_time
            percentage = index / total * 100 if total else 100

            print(
                f"\rProgresso: {index:,}/{total:,} "
                f"({percentage:.1f}%) | "
                f"Tempo: {elapsed:.1f}s",
                end="",
                flush=True,
            )

    equivalent_groups = []
    duplicated_files = 0
    changed_color_files = 0

    for fingerprint, items in groups.items():
        if len(items) < 2:
            continue

        items.sort(key=lambda item: item["file"])

        base = items[0]
        variants = [item["file"] for item in items[1:]]

        color_changes = []

        for variant in items[1:]:
            changes = compare_colors(
                base["colors"],
                variant["colors"],
            )

            if isinstance(changes, list) and changes:
                changed_color_files += 1

            color_changes.append({
                "file": variant["file"],
                "changes": changes,
                "changed_colors_count": (
                    len(changes) if isinstance(changes, list) else None
                ),
            })

        duplicated_files += len(items)

        equivalent_groups.append({
            "hash": fingerprint,
            "count": len(items),
            "base": base["file"],
            "files": [item["file"] for item in items],
            "variants": variants,
            "color_changes": color_changes,
        })

    equivalent_groups.sort(
        key=lambda group: (-group["count"], group["base"])
    )

    result = {
        "source_directory": str(spritesheets_dir),
        "total_svg_files": total,
        "analyzed_files": total - len(errors),
        "failed_files": len(errors),
        "unique_structures": len(groups),
        "equivalent_groups_count": len(equivalent_groups),
        "files_in_equivalent_groups": duplicated_files,
        "potential_reduction": (
            duplicated_files - len(equivalent_groups)
        ),
        "files_with_color_changes": changed_color_files,
        "groups": equivalent_groups,
        "errors": errors,
    }

    with output_file.open("w", encoding="utf-8") as file:
        json.dump(result, file, ensure_ascii=False, indent=2)

    elapsed = time.time() - start_time

    print("\n\nAnálise concluída!")
    print(f"Arquivos analisados: {result['analyzed_files']:,}")
    print(f"Grupos equivalentes: {len(equivalent_groups):,}")
    print(f"Arquivos em grupos equivalentes: {duplicated_files:,}")
    print(f"Arquivos com mudanças de cor: {changed_color_files:,}")
    print(f"Redução potencial: {result['potential_reduction']:,}")
    print(f"Arquivos com erro: {len(errors):,}")
    print(f"Tempo total: {elapsed:.1f}s")
    print(f"Resultado: {output_file}")


if __name__ == "__main__":
    main()
