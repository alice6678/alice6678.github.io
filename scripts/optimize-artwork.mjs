import sharp from "sharp";
import { mkdir, stat } from "node:fs/promises";
import { basename, join } from "node:path";

const sourceDir = "Ta3liii9a_Posters";
const outputDir = join(sourceDir, "optimized");
const files = [
  "01_Crimson_Porsche_911_Studio.jpg",
  "02_The_Weeknd_After_Hours_Profile.jpg",
  "03_Kendrick_Lamar_Duckworth_Crown.jpg",
  "04_Frieren_Watercolor_Journey.jpg",
  "05_Cosmic_Chess_Ascension.jpg",
  "06_Socrates_Think_For_Yourself.jpg",
  "07_Blooming_Mind_Surreal_Portrait.jpg",
  "08_BMW_M4_Coupe_Specs_Edition.jpg",
  "09_Lose_Your_Mind_Cosmic_Vinyl.jpg",
  "10_The_Thinker_of_Athens.jpg"
];
const widths = [480, 960, 1440];

await mkdir(outputDir, { recursive: true });
console.log("Creating responsive WebP derivatives; source artwork remains untouched.");

for (const file of files) {
  const input = join(sourceDir, file);
  const sourceStats = await stat(input);
  const metadata = await sharp(input).metadata();
  const base = basename(file, ".jpg");

  for (const width of widths.filter(value => value < (metadata.width || 0))) {
    const output = join(outputDir, base + "-" + width + ".webp");
    const result = await sharp(input)
      .rotate()
      .resize({ width, withoutEnlargement: true })
      .webp({ quality: 84, effort: 5, smartSubsample: true })
      .toFile(output);
    console.log(
      base + " " + width + "w: " + sourceStats.size + " -> " +
      result.size + " bytes (" + result.width + "x" + result.height + ")"
    );
  }
}
