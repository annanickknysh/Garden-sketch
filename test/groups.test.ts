import { test } from "node:test";
import assert from "node:assert/strict";
import { groupConcentric } from "../src/recognize/groups.js";
import type { Ring } from "../src/recognize/rings.js";

const r = (x: number, y: number, d: number, confidence = 0.9): Ring => ({ x, y, diameterPx: d, confidence });

test("совпадающие центры — одно растение с двумя возрастами", () => {
  const g = groupConcentric([r(50, 50, 40), r(52, 50, 80)]);
  assert.equal(g.length, 1);
  assert.equal(g[0].outer.diameterPx, 80);
  assert.equal(g[0].inner?.diameterPx, 40);
});

test("центры разошлись больше допуска — два растения", () => {
  const g = groupConcentric([r(50, 50, 40), r(90, 50, 80)]); // 40 px > 0.2 × 40
  assert.equal(g.length, 2);
});

test("одиночные кольца остаются без внутреннего круга", () => {
  const g = groupConcentric([r(20, 20, 30), r(100, 20, 30), r(200, 20, 30)]);
  assert.equal(g.length, 3);
  assert.ok(g.every((p) => !p.inner));
});

test("внутренний круг забирает только свой — третий рядом остаётся", () => {
  const g = groupConcentric([r(100, 100, 60), r(104, 100, 24), r(140, 100, 20)]);
  // (140,100) отстоит на 40 px = 1.33 R_outer → отдельное растение
  assert.equal(g.length, 2);
  const merged = g.find((p) => p.inner);
  assert.ok(merged && merged.inner.diameterPx === 24);
});
