import { test } from "node:test";
import assert from "node:assert/strict";
import { detectBuildings } from "../src/recognize/buildings.js";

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

function ink(img: Img, x0: number, y0: number, w: number, h: number, c: [number, number, number] = [30, 30, 30]): void {
  for (let y = y0; y < y0 + h; y++) {
    for (let x = x0; x < x0 + w; x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const i = (y * img.width + x) * 4;
      img.data[i] = c[0];
      img.data[i + 1] = c[1];
      img.data[i + 2] = c[2];
    }
  }
}

/** Прямоугольный контур стен толщиной t с проёмом двери gap в нижней стене. */
function house(img: Img, x0: number, y0: number, w: number, h: number, t: number, gap: number): void {
  ink(img, x0, y0, w, t);
  ink(img, x0, y0, t, h);
  ink(img, x0 + w - t, y0, t, h);
  ink(img, x0, y0 + h - t, (w - gap) / 2, t);
  ink(img, x0 + (w + gap) / 2, y0 + h - t, (w - gap) / 2, t);
}

test("дом с дверным проёмом находится как замкнутая область", () => {
  const img = canvas(300, 260);
  house(img, 40, 40, 200, 160, 4, 44);
  const found = detectBuildings(img, { closePx: 24 });
  assert.equal(found.length, 1);
  const b = found[0];
  assert.ok(b.areaPx > 180 * 140 * 0.75 && b.areaPx < 210 * 170, `area=${b.areaPx}`);
  assert.ok(b.polygon.length >= 4 && b.polygon.length <= 12, `pts=${b.polygon.length}`);
});

test("внутренняя перегородка (навес) не считается отдельным зданием", () => {
  const img = canvas(460, 360);
  house(img, 30, 30, 400, 300, 4, 30);
  // перегородка в углу: маленькая замкнутая комната внутри дома
  ink(img, 40, 40, 3, 90);
  ink(img, 40, 40, 110, 3);
  ink(img, 147, 40, 3, 90);
  ink(img, 40, 127, 110, 3);
  const found = detectBuildings(img, { closePx: 16 });
  assert.equal(found.length, 1);
});

test("маленькая область меньше 4 м² отбрасывается", () => {
  const img = canvas(200, 200);
  // 20 px/м: дом 34×34 px — меньше 4 м²
  house(img, 20, 20, 40, 40, 3, 10);
  house(img, 120, 90, 26, 26, 3, 10);
  const found = detectBuildings(img, { closePx: 5, mpp: 0.05, minAreaM2: 4 });
  assert.equal(found.length, 0);
});

test("светлая сетка и зелёные линии зданием не считаются", () => {
  const img = canvas(300, 260);
  for (let x = 0; x < 300; x += 40) ink(img, x, 0, 1, 260, [205, 205, 205]);
  for (let y = 0; y < 260; y += 40) ink(img, 0, y, 300, 1, [205, 205, 205]);
  // зелёное кольцо
  for (let a = 0; a < 360; a += 1) {
    const rad = (a * Math.PI) / 180;
    ink(img, Math.round(150 + Math.cos(rad) * 50), Math.round(130 + Math.sin(rad) * 50), 3, 3, [50, 160, 70]);
  }
  const found = detectBuildings(img, { closePx: 10 });
  assert.equal(found.length, 0);
});

test("чёрная сетка при известных метрах не даёт зданий", () => {
  const img = canvas(300, 260);
  for (let x = 0; x < 300; x += 40) ink(img, x, 0, 1, 260);
  for (let y = 0; y < 260; y += 40) ink(img, 0, y, 300, 1);
  // 40 px при 20 px/м = 2 м; клетка 1,95 × 1,95 м ≈ 3,8 м² < 4 м²
  const found = detectBuildings(img, { closePx: 6, mpp: 0.05, minAreaM2: 4 });
  assert.equal(found.length, 0);
});

test("комнаты за тонкими перегородками — одно здание", () => {
  const img = canvas(460, 360);
  house(img, 30, 30, 400, 300, 4, 30);
  // внутренняя перегородка от стены до стены делит дом на две комнаты
  ink(img, 228, 30, 4, 300);
  const found = detectBuildings(img, { closePx: 16 });
  assert.equal(found.length, 1);
  assert.ok(found[0].areaPx > 100000, `area=${found[0].areaPx}`);
});
