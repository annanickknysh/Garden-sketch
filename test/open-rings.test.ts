import { test } from "node:test";
import assert from "node:assert/strict";
import { detectOpenRings } from "../src/recognize/rings.js";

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

function greenDot(img: Img, cx: number, cy: number, radius: number): void {
  for (let y = Math.floor(cy - radius); y <= Math.ceil(cy + radius); y++) {
    for (let x = Math.floor(cx - radius); x <= Math.ceil(cx + radius); x++) {
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      if (Math.hypot(x - cx, y - cy) > radius) continue;
      const i = (y * img.width + x) * 4;
      img.data[i] = 50;
      img.data[i + 1] = 160;
      img.data[i + 2] = 70;
    }
  }
}

function arc(img: Img, cx: number, cy: number, r: number, thick: number, fromDeg: number, toDeg: number): void {
  for (let a = fromDeg; a <= toDeg; a += 0.25) {
    const rad = (a * Math.PI) / 180;
    for (let t = -thick / 2; t <= thick / 2; t += 0.5) {
      const x = Math.round(cx + Math.cos(rad) * (r + t));
      const y = Math.round(cy + Math.sin(rad) * (r + t));
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const i = (y * img.width + x) * 4;
      img.data[i] = 50;
      img.data[i + 1] = 160;
      img.data[i + 2] = 70;
    }
  }
}

test("кольцо с просветом и точкой в центре — кандидат с уверенностью ниже 0,6", () => {
  const img = canvas(200, 200);
  arc(img, 100, 100, 40, 4, 20, 320); // просвет 60°
  greenDot(img, 100, 100, 2.5);
  const open = detectOpenRings(img);
  assert.equal(open.length, 1);
  assert.ok(open[0].diameterPx > 72 && open[0].diameterPx < 92, `d=${open[0].diameterPx}`);
  assert.ok(open[0].confidence < 0.6);
});

test("точка без кольца — не кандидат", () => {
  const img = canvas(200, 200);
  greenDot(img, 100, 100, 2.5);
  assert.equal(detectOpenRings(img).length, 0);
});

test("замкнутое кольцо с точкой не считается незамкнутым", () => {
  const img = canvas(200, 200);
  arc(img, 100, 100, 40, 4, 0, 360);
  greenDot(img, 100, 100, 2.5);
  assert.equal(detectOpenRings(img).length, 0);
});

test("короткая дуга (линии меньше половины окружности) — не кандидат", () => {
  const img = canvas(200, 200);
  arc(img, 100, 100, 40, 4, 0, 140);
  greenDot(img, 100, 100, 2.5);
  assert.equal(detectOpenRings(img).length, 0);
});
