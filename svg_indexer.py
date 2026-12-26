import json
import sys
import time
from pathlib import Path


def main():
    script_dir = Path(__file__).resolve().parent

    if len(sys.argv) > 1:
        spritesheets_dir = Path(sys.argv[1]).expanduser().resolve()
    else:
        spritesheets_dir = script_dir / "spritesheets"

    output_file = script_dir / "svg_indexer_result.json"

    if not spritesheets_dir.is_dir():
        print(f"Error: directory not found: {spritesheets_dir}")
        sys.exit(1)

    print(f"Scanning directory: {spritesheets_dir}")
    print("Searching for SVG files...")

    svg_files = sorted(
        path for path in spritesheets_dir.rglob("*")
        if path.is_file() and path.suffix.lower() == ".svg"
    )

    total = len(svg_files)
    print(f"Found {total:,} SVG files.")
    print("Building SVG index...\\n")

    start_time = time.time()
    files = {}

    for index, path in enumerate(svg_files, 1):
        relative_path = path.relative_to(
            spritesheets_dir
        ).as_posix()

        # Use the relative path as the key to prevent duplicate filenames
        # in different subdirectories from overwriting each other.
        files[relative_path] = {
            "name": path.stem,
            "path": relative_path,
        }

        if index % 500 == 0 or index == total:
            elapsed = time.time() - start_time
            percentage = index / total * 100 if total else 100

            print(
                f"\\rProgress: {index:,}/{total:,} "
                f"({percentage:.1f}%) | "
                f"Elapsed: {elapsed:.1f}s",
                end="",
                flush=True,
            )

    result = {
        "source_directory": str(spritesheets_dir),
        "total_svg_files": total,
        "files": files,
    }

    with output_file.open("w", encoding="utf-8") as file:
        json.dump(result, file, ensure_ascii=False, indent=2)

    elapsed = time.time() - start_time

    print("\\n\\nIndex generation completed!")
    print(f"SVG files indexed: {total:,}")
    print(f"Total time: {elapsed:.1f}s")
    print(f"Output: {output_file}")


if __name__ == "__main__":
    main()
