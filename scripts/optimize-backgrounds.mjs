import sharp from "sharp";
import { mkdir, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const output = new URL("../src/assets/optimized/", import.meta.url);
await mkdir(output, { recursive: true });
for (const [source, target] of [
  ["WEDDING CARD ERNI & AMIRUL 4.png", "opening.webp"],
  ["WEDDING CARD ERNI & AMIRUL 3.png", "pages.webp"],
]) {
  const input = new URL(`../src/assets/${source}`, import.meta.url);
  const destination = new URL(target, output);
  // Retain source dimensions and artwork geometry; only change the encoding.
  await sharp(fileURLToPath(input)).webp({ quality: 88, effort: 6 }).toFile(fileURLToPath(destination));
  console.log(`${target}: ${(await stat(input)).size} -> ${(await stat(destination)).size} bytes`);
}
