import assert from "node:assert/strict";
import test from "node:test";
import { detectBlackRings, detectRings } from "../src/recognize/rings.ts";

function image(w: number, h: number): { width: number; height: number; data: Uint8ClampedArray } {
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < w * h; i++) {
    data[i * 4] = 255;
    data[i * 4 + 1] = 255;
    data[i * 4 + 2] = 255;
    data[i * 4 + 3] = 255;
  }
  return { width: w, height: h, data };
}
function ring(img: any, cx: number, cy: number, r: number, rgb: [number, number, number]) {
  for (let y = 0; y < img.height; y++) {
    for (let x = 0; x < img.width; x++) {
      const d = Math.hypot(x - cx, y - cy);
      if (Math.abs(d - r) <= 1.6) {
        const i = (y * img.width + x) * 4;
        img.data[i] = rgb[0];
        img.data[i + 1] = rgb[1];
        img.data[i + 2] = rgb[2];
      }
    }
  }
}

test("чёрный круг — кандидат в чан, зелёное кольцо — куст (Т-4.2)", () => {
  const img = image(160, 160);
  ring(img, 40, 40, 18, [40, 140, 60]); // зелёное кольцо
  ring(img, 115, 115, 22, [20, 20, 20]); // чёрный круг
  const green = detectRings(img);
  const black = detectBlackRings(img);
  assert.equal(green.length, 1, "зелёное кольцо одно");
  assert.ok(Math.hypot(green[0]!.x - 40, green[0]!.y - 40) < 3);
  assert.equal(black.length, 1, "чёрный круг один");
  assert.ok(Math.hypot(black[0]!.x - 115, black[0]!.y - 115) < 3);
  assert.ok(black[0]!.diameterPx > 40 && black[0]!.diameterPx < 50, `диаметр ${black[0]!.diameterPx}`);
});

test("зелёное кольцо не считается чёрным кругом", () => {
  const img = image(100, 100);
  ring(img, 50, 50, 20, [40, 140, 60]);
  assert.equal(detectBlackRings(img).length, 0);
});
