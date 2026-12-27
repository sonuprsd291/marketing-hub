import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { BRAND, MARK, WORD } from "../lib/brand.ts";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const lum = (hex) => { const [r, g, b] = [1, 3, 5].map((i) => { const c = parseInt(hex.slice(i, i + 2), 16) / 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const contrast = (a, b) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi + 0.05) / (lo + 0.05); };

test("the icon and logo files match the drawing in lib/brand.ts", () => {
  for (const file of ["app/icon.svg", "public/brand/mark.svg", "public/brand/logo.svg", "public/brand/logo-on-dark.svg"]) {
    assert.ok(read(file).includes(MARK.m) && read(file).includes(MARK.spark), `${file} is out of date: run npx tsx scripts/build-brand.ts`);
  }
  assert.ok(read("public/brand/logo.svg").includes(WORD.marketing));
  for (const file of ["app/favicon.ico", "app/apple-icon.png", "public/icon-192.png", "public/icon-512.png", "public/icon-maskable-512.png"]) assert.ok(existsSync(new URL(`../${file}`, import.meta.url)), file);
});

test("the app, phone bar and installed app all use the brand blue", () => {
  const blue = BRAND.blue.toLowerCase();
  assert.ok(read("app/globals.css").includes(`--accent:${blue}`));
  assert.ok(read("app/layout.tsx").toLowerCase().includes(`themecolor: "${blue}"`));
  assert.ok(read("app/manifest.ts").toLowerCase().includes(`theme_color: "${blue}"`));
});

test("brand colours are readable where text uses them", () => {
  assert.ok(contrast(BRAND.blue, "#FFFFFF") >= 4.5);
  assert.ok(contrast(BRAND.sky, BRAND.night) >= 4.5);
  assert.ok(contrast(BRAND.spark, BRAND.blue) >= 3);
});
