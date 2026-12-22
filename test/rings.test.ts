import { test } from "node:test";
import assert from "node:assert/strict";
import { detectRings, closeMask, type ImageLike } from "../src/recognize/rings.js";

function blank(w: number, h: number): ImageLike {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  return { width: w, height: h, data };
}

function ink(img: ImageLike, x: number, y: number, r = 60, g = 160, b = 80) {
  if (x < 0 || y < 0 || x >= img.width || y >= img.height) return;
  const i = (y * img.width + x) * 4;
  img.data[i] = r;
  img.data[i + 1] = g;
  img.data[i + 2] = b;
  img.data[i + 3] = 255;
}

function ring(img: ImageLike, cx: number, cy: number, radius: number, thickness = 3) {
  for (let a = 0; a < 360; a += 0.25) {
    const rad = (a * Math.PI) / 180;
    for (let t = 0; t < thickness; t++) {
      const rr = radius - thickness / 2 + t;
      ink(img, Math.round(cx + Math.cos(rad) * rr), Math.round(cy + Math.sin(rad) * rr));
    }
  }
}

function box(img: ImageLike, x: number, y: number, w: number, h: number, thickness = 3) {
  for (let t = 0; t < thickness; t++) {
    for (let xx = x; xx < x + w; xx++) {
      ink(img, xx, y + t);
      ink(img, xx, y + h - 1 - t);
    }
    for (let yy = y; yy < y + h; yy++) {
      ink(img, x + t, yy);
      ink(img, x + w - 1 - t, yy);
    }
  }
}

test("находит три отдельных кольца и их центры/диаметры", () => {
  const img = blank(400, 260);
  ring(img, 70, 70, 30, 4);
  ring(img, 190, 70, 45, 4);
  ring(img, 320, 70, 20, 4);
  const rings = detectRings(img);
  assert.equal(rings.length, 3);
  const sorted = [...rings].sort((a, b) => a.x - b.x);
  assert.ok(Math.abs(sorted[0].x - 70) < 2 && Math.abs(sorted[0].y - 70) < 2);
  // диаметр по середине линии: кольцо радиуса 30 толщиной 4 → 60 px
  assert.ok(Math.abs(sorted[0].diameterPx - 60) < 4, `d=${sorted[0].diameterPx}`);
  assert.ok(Math.abs(sorted[1].diameterPx - 90) < 4, `d=${sorted[1].diameterPx}`);
});

test("касающиеся кольца различаются как два растения", () => {
  const img = blank(400, 300);
  ring(img, 100, 150, 40, 4);
  ring(img, 180, 150, 40, 4); // центры на 80 = r1 + r2, кольца касаются
  ring(img, 300, 150, 30, 4);
  const rings = detectRings(img);
  assert.equal(rings.length, 3);
});

test("прямоугольник и незамкнутое кольцо не считаются растением", () => {
  const img = blank(400, 300);
  box(img, 200, 60, 80, 120, 4);
  // незамкнутое кольцо: дуга 300°
  for (let a = 0; a < 300; a += 0.5) {
    const rad = (a * Math.PI) / 180;
    for (let t = 0; t < 4; t++) {
      ink(img, Math.round(90 + Math.cos(rad) * (40 - 2 + t)), Math.round(150 + Math.sin(rad) * (40 - 2 + t)));
    }
  }
  const rings = detectRings(img);
  assert.equal(rings.length, 0);
});

test("закрытие заделывает просвет в линии на 2 пикселя", () => {
  const img = blank(200, 200);
  ring(img, 100, 100, 40, 3);
  // просвет: стираем кусок кольца шириной ~2px
  for (let y = 140; y < 143; y++) for (let x = 98; x < 102; x++) {
    const i = (y * 200 + x) * 4;
    img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
  }
  const before = new Uint8Array(200 * 200);
  for (let y = 0; y < 200; y++) for (let x = 0; x < 200; x++) {
    const i = (y * 200 + x) * 4;
    const g = img.data[i + 1];
    if (g && g < 220 && g > img.data[i] + 20) before[y * 200 + x] = 1;
  }
  const closed = closeMask(before, 200, 200, 2);
  assert.equal(detectRings(img).length, 1);
  // после закрытия в просвете появились пиксели линии
  let filled = 0;
  for (let y = 140; y < 143; y++) for (let x = 98; x < 102; x++) filled += closed[y * 200 + x] ?? 0;
  assert.ok(filled > 0, "просвет должен заделаться");
});
