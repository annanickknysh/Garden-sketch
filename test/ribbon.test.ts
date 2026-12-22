import { test } from "node:test";
import assert from "node:assert/strict";
import { ribbon } from "../src/recognize/ribbon.js";

function area(poly: { x: number; y: number }[]): number {
  let s = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    s += a.x * b.y - b.x * a.y;
  }
  return Math.abs(s) / 2;
}

test("прямая лента: площадь равна длина × ширина", () => {
  const poly = ribbon([{ x: 0, y: 0 }, { x: 100, y: 0 }], 20);
  assert.equal(poly.length, 4);
  assert.ok(Math.abs(area(poly) - 100 * 20) < 1e-6, `area=${area(poly)}`);
});

test("лента по ломаной повторяет изгиб и держит ширину", () => {
  const line = [{ x: 0, y: 0 }, { x: 80, y: 0 }, { x: 80, y: 60 }];
  const poly = ribbon(line, 20);
  assert.equal(poly.length, 6);
  const a = area(poly);
  // длина 140, ширина 20 → около 2800 (изгиб добавляет/убирает углы)
  assert.ok(a > 140 * 20 * 0.9 && a < 140 * 20 * 1.15, `area=${a}`);
});
