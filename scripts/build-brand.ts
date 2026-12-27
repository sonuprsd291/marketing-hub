/** Writes every logo and icon file from lib/brand.ts. Run after changing the logo: npx tsx scripts/build-brand.ts */
import { mkdirSync, writeFileSync } from "node:fs";
import sharp from "sharp";
import { BRAND, MARK, TILE_SCALE, WORD, place } from "../lib/brand";

const mark = (scale: number, m: string, spark: string) => `<g transform="${place(scale)}" fill="none"><path d="${MARK.m}" stroke="${m}" stroke-width="${MARK.mWidth}"/><path d="${MARK.spark}" stroke="${spark}" stroke-width="${MARK.sparkWidth}" stroke-linecap="round"/></g>`;
const box = (inner: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">${inner}</svg>\n`;
const tile = (scale = TILE_SCALE, radius = 116) => box(`<rect width="512" height="512" rx="${radius}" fill="${BRAND.blue}"/>${mark(scale, "#fff", BRAND.spark)}`);
const [, , wordW] = WORD.viewBox.split(" ").map(Number);
const full = (text: string, hub: string) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${wordW + 1180} 1000" width="${Math.round((wordW + 1180) / 5)}" height="200"><g transform="scale(1.953)"><rect width="512" height="512" rx="116" fill="${BRAND.blue}"/>${mark(TILE_SCALE, "#fff", BRAND.spark)}</g><g transform="translate(1180 770)"><path fill="${text}" d="${WORD.marketing}"/><path fill="${hub}" d="${WORD.hub}"/></g></svg>\n`;
const png = (svg: string, size: number) => sharp(Buffer.from(svg), { density: 288 }).resize(size, size).png({ compressionLevel: 9 }).toBuffer();

/** An .ico holding PNG images, which every current browser reads. */
function ico(images: { size: number; data: Buffer }[]) {
  const head = Buffer.alloc(6 + 16 * images.length);
  head.writeUInt16LE(1, 2); head.writeUInt16LE(images.length, 4);
  let offset = head.length;
  images.forEach(({ size, data }, i) => {
    const at = 6 + 16 * i;
    head.writeUInt8(size, at); head.writeUInt8(size, at + 1); head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6);
    head.writeUInt32LE(data.length, at + 8); head.writeUInt32LE(offset, at + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...images.map((i) => i.data)]);
}

async function main() {
  mkdirSync("public/brand", { recursive: true });
  writeFileSync("app/icon.svg", tile());
  const square = tile(TILE_SCALE * 0.94, 0); // phones round the corners themselves
  writeFileSync("app/apple-icon.png", await png(square, 180));
  for (const size of [192, 512]) writeFileSync(`public/icon-${size}.png`, await png(tile(), size));
  writeFileSync("public/icon-maskable-512.png", await png(tile(0.64, 0), 512));
  writeFileSync("app/favicon.ico", ico(await Promise.all([16, 32, 48].map(async (size) => ({ size, data: await png(tile(0.94, 100), size) })))));
  const files = { "mark": tile(), "mark-blue": box(mark(1, BRAND.blue, BRAND.blue)), "mark-white": box(mark(1, "#fff", "#fff")), "logo": full(BRAND.ink, BRAND.blue), "logo-on-dark": full("#fff", BRAND.sky) };
  for (const [name, svg] of Object.entries(files)) {
    writeFileSync(`public/brand/${name}.svg`, svg);
    writeFileSync(`public/brand/${name}.png`, await sharp(Buffer.from(svg), { density: 144 }).resize({ height: name.startsWith("logo") ? 400 : 1024 }).png({ compressionLevel: 9 }).toBuffer());
  }
}
main();
