import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";

const projectRoot = process.cwd();
const iconSvg = await readFile(path.join(projectRoot, "icon.svg"), "utf8");
const renderPng = (size: number) =>
  Buffer.from(
    new Resvg(iconSvg, { fitTo: { mode: "width", value: size } })
      .render()
      .asPng(),
  );
const png = renderPng(256);
const iconDirectory =
  process.env.DESKTOP_ICON_DIR ?? path.join(projectRoot, "build", "icons");
await mkdir(iconDirectory, { recursive: true });
await writeFile(path.join(iconDirectory, "app.png"), png);

const iconSizes = [16, 24, 32, 48, 64, 128, 256];
const iconPngs = iconSizes.map(renderPng);
const icoHeaderLength = 6 + iconSizes.length * 16;
const icoLength =
  icoHeaderLength + iconPngs.reduce((total, image) => total + image.length, 0);
const ico = Buffer.alloc(icoLength);
ico.writeUInt16LE(0, 0);
ico.writeUInt16LE(1, 2);
ico.writeUInt16LE(iconSizes.length, 4);

let imageOffset = icoHeaderLength;
for (const [index, size] of iconSizes.entries()) {
  const image = iconPngs[index];
  const entryOffset = 6 + index * 16;
  ico.writeUInt8(size === 256 ? 0 : size, entryOffset);
  ico.writeUInt8(size === 256 ? 0 : size, entryOffset + 1);
  ico.writeUInt8(0, entryOffset + 2);
  ico.writeUInt8(0, entryOffset + 3);
  ico.writeUInt16LE(1, entryOffset + 4);
  ico.writeUInt16LE(32, entryOffset + 6);
  ico.writeUInt32LE(image.length, entryOffset + 8);
  ico.writeUInt32LE(imageOffset, entryOffset + 12);
  image.copy(ico, imageOffset);
  imageOffset += image.length;
}

await writeFile(path.join(iconDirectory, "app.ico"), ico);
