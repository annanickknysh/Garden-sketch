import { test } from "node:test";
import assert from "node:assert/strict";
import { detectPaths, detectWater } from "../src/recognize/regions.js";

type Img = { width: number; height: number; data: Uint8Array };

function canvas(w: number, h: number): Img {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = 255;
    data[i * 4 + 1] = 255;
    data[i * 4 + 2] = 255;
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}

function px(img: Img, x: number, y: number, r: number, g: number, b: number): void {
  const i = (y * img.width + x) * 4;
  img.data[i] = r;
  img.data[i + 1] = g;
  img.data[i + 2] = b;
  img.data[i + 3] = 255;
}

function fillRect(img: Img, x0: number, y0: number, w: number, h: number, c: [number, number, number]): void {
  for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) px(img, x, y, c[0], c[1], c[2]);
}

function outlineRect(img: Img, x0: number, y0: number, w: number, h: number, t: number, c: [number, number, number]): void {
  fillRect(img, x0, y0, w, t, c);
  fillRect(img, x0, y0 + h - t, w, t, c);
  fillRect(img, x0, y0, t, h, c);
  fillRect(img, x0 + w - t, y0, t, h, c);
}

const OCHRE: [number, number, number] = [190, 150, 70];
const BLUE: [number, number, number] = [120, 200, 240];
const GREEN: [number, number, number] = [50, 160, 70];

test("голубая заливка находится как пруд с площадью и контуром", () => {
  const img = canvas(300, 240);
  fillRect(img, 40, 50, 120, 70, BLUE);
  const water = detectWater(img);
  assert.equal(water.length, 1);
  const p = water[0];
  assert.ok(p.areaPx > 120 * 70 * 0.85 && p.areaPx < 120 * 70 * 1.3, `area=${p.areaPx}`);
  assert.ok(p.polygon.length >= 4 && p.polygon.length <= 8, `pts=${p.polygon.length}`);
  assert.ok(Math.abs(p.centroid.x - 100) < 4 && Math.abs(p.centroid.y - 85) < 4);
});

test("два пруда — два объекта, мелкое пятно отбрасывается", () => {
  const img = canvas(400, 240);
  fillRect(img, 30, 40, 90, 60, BLUE);
  fillRect(img, 220, 120, 110, 70, BLUE);
  fillRect(img, 380, 10, 5, 5, BLUE);
  const water = detectWater(img);
  assert.equal(water.length, 2);
  assert.ok(water[0].areaPx > water[1].areaPx);
});

test("зелёные кольца и серая сетка не считаются водой", () => {
  const img = canvas(300, 300);
  outlineRect(img, 20, 20, 120, 120, 4, GREEN);
  fillRect(img, 0, 200, 300, 1, [205, 205, 205]);
  const water = detectWater(img);
  assert.equal(water.length, 0);
});

test("дорожка между охристыми линиями: одна полоса, ширина около 26 px", () => {
  const img = canvas(320, 140);
  // полоса 30 px шириной, 220 px длиной, линия 3 px
  outlineRect(img, 40, 40, 220, 30, 3, OCHRE);
  const paths = detectPaths(img);
  assert.equal(paths.length, 1);
  const p = paths[0];
  assert.ok(p.widthPx > 20 && p.widthPx < 36, `width=${p.widthPx}`);
  assert.ok(p.areaPx > 220 * 20 && p.areaPx < 220 * 34);
});

test("незамкнутая охристая линия — не дорожка", () => {
  const img = canvas(320, 140);
  outlineRect(img, 40, 40, 220, 30, 3, OCHRE);
  // стираем один конец — область больше не замкнута
  fillRect(img, 255, 40, 8, 30, [255, 255, 255]);
  const paths = detectPaths(img);
  assert.equal(paths.length, 0);
});
