import { test } from "node:test";
import assert from "node:assert/strict";
import { detectGrid, metersPerPixel, pixelDistanceMeters, type ImageLike } from "../src/grid/detect.js";

function blank(w: number, h: number): ImageLike {
  const data = new Uint8ClampedArray(w * h * 4).fill(255);
  for (let i = 3; i < data.length; i += 4) data[i] = 255;
  return { width: w, height: h, data };
}

function put(img: ImageLike, x: number, y: number, v: number, alpha = 255) {
  const i = (y * img.width + x) * 4;
  img.data[i] = v;
  img.data[i + 1] = v;
  img.data[i + 2] = v;
  img.data[i + 3] = alpha;
}

function drawGrid(img: ImageLike, step: number, offX: number, offY: number, value = 200) {
  for (let x = offX; x < img.width; x += step) for (let y = 0; y < img.height; y++) put(img, x, y, value);
  for (let y = offY; y < img.height; y += step) for (let x = 0; x < img.width; x++) put(img, x, y, value);
}

function addBlob(img: ImageLike, cx: number, cy: number, r: number, value = 60) {
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (Math.abs(d - r) < 1.2) put(img, x, y, value);
    }
  }
}

test("находит сетку: шаг, смещение, число линий", () => {
  const img = blank(640, 900);
  drawGrid(img, 100, 23, 47);
  const g = detectGrid(img);
  assert.ok(g, "сетка должна найтись");
  assert.ok(Math.abs(g.cellPx - 100) < 1.5, `шаг ${g.cellPx}`);
  assert.ok(Math.abs(g.offsetX - 23) < 2, `offsetX ${g.offsetX}`);
  assert.ok(Math.abs(g.offsetY - 47) < 2, `offsetY ${g.offsetY}`);
  assert.ok(g.linesX.length >= 6 && g.linesY.length >= 8);
  assert.ok(g.confidence > 0.9);
});

test("не путает сетку с окружностями и шумом", () => {
  const img = blank(640, 900);
  drawGrid(img, 100, 23, 47);
  // круги и толстые линии поверх — как рисунок растений
  for (let i = 0; i < 25; i++) addBlob(img, 40 + ((i * 97) % 560), 60 + ((i * 173) % 800), 15 + (i % 40));
  const g = detectGrid(img);
  assert.ok(g);
  assert.ok(Math.abs(g.cellPx - 100) < 1.5, `шаг ${g.cellPx}`);
  assert.ok(g.confidence > 0.8);
});

test("сетки нет — возвращает null", () => {
  const img = blank(640, 900);
  for (let i = 0; i < 30; i++) addBlob(img, 30 + ((i * 71) % 580), 40 + ((i * 113) % 820), 10 + (i % 35));
  assert.equal(detectGrid(img), null);
});

test("слишком редкая сетка не считается", () => {
  const img = blank(600, 800);
  drawGrid(img, 250, 60, 80);
  assert.equal(detectGrid(img), null);
});

test("метров в пикселе и расстояние по двум точкам", () => {
  const img = blank(600, 800);
  drawGrid(img, 142, 100, 47);
  const g = detectGrid(img)!;
  assert.ok(g);
  const mpp = metersPerPixel(g, 2);
  assert.ok(Math.abs(mpp - 2 / 142) < 1e-6);
  // 1 клетка по диагонали = 142 px = 2 м
  assert.ok(Math.abs(pixelDistanceMeters({ x: 100, y: 100 }, { x: 242, y: 100 }, mpp) - 2) < 1e-6);
});
