import sharp from "sharp";
import { stat } from "node:fs/promises";
import { basename } from "node:path";

console.log("Preparing responsive WebP artwork variants.");

const files = [
  "anime_toji.png",
  "maldini.png",
  "alice_in_borderland.png",
  "mpsy.png"
];

for (const file of files) {
  const output = file.replace(/\.png$/i, ".webp");
  const before = await stat(file);
  const result = await sharp(file)
    .rotate()
    .resize({ width: 1800, height: 2400, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 82, effort: 5, smartSubsample: true })
    .toFile(output);
  const ratio = ((1 - result.size / before.size) * 100).toFixed(1);
  console.log(
    basename(file) + " -> " + basename(output) + " | " + before.size + " -> " + result.size +
    " bytes | " + ratio + "% smaller | " + result.width + "x" + result.height
  );
}
