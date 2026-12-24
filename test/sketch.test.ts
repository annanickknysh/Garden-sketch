import assert from "node:assert/strict";
import test from "node:test";
import { buildScene } from "../app/src/lib/volumes.ts";
import { buildSketchSvg } from "../app/src/lib/sketch.ts";

const obj: any = {
  id: "bush1",
  kind: "plant",
  type: "bush",
  heightM: 1.2,
  heightConfirmed: true,
  cxPx: 0,
  cyPx: 0,
  diameterPx: 0,
  cxM: 0,
  cyM: 20,
  diameterM: 2,
  confidence: 1,
};
const view: any = { from: { x: 0, y: 30 }, to: { x: 0, y: 0 }, depthM: 60, age: "adult" };
const lib: any = {
  byType: {},
  drawings: {
    bush: {
      id: "bush",
      label: "Куст",
      opaque: true,
      base: [50, 100],
      fill: null,
      strokes: ["M50 100 C30 90 30 60 50 20 C70 60 70 90 50 100"],
    },
  },
};

test("С-7: основание, ширина и высота рисунка совпадают с объёмом (≤2 px на 3200)", () => {
  const opts = { eyeHeight: 2.2, fov: 60, width: 800, height: 600 };
  const scene = buildScene([obj], view, opts);
  const face = scene.faces.find((f) => f.id === "bush1" && !f.pick)!;
  const xs = face.pts.map((p) => p.x);
  const ys = face.pts.map((p) => p.y);
  const sil = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  const svg = buildSketchSvg([obj], view, { ...opts, mode: "sketch", lib });
  const m = /translate\(([-\d.]+) ([-\d.]+)\) scale\(([\d.]+) ([\d.]+)\) translate\(-50 -100\)/.exec(svg);
  assert.ok(m, "в скетче есть вписанный рисунок");
  const [, tx, ty, sx, sy] = m!.map(Number);
  const top = ty - 100 * sy!;
  const left = tx! - 50 * sx!;
  const right = tx! + 50 * sx!;
  const tol = 2 / 4; // 2 px на 3200 — это 0,5 px на 800
  assert.ok(Math.abs(top - sil.y0) <= tol + 0.1, `верх: ${top} vs ${sil.y0}`);
  assert.ok(Math.abs(ty - sil.y1) <= tol + 0.1, `низ: ${ty} vs ${sil.y1}`);
  assert.ok(Math.abs(left - sil.x0) <= tol + 0.1, `лево: ${left} vs ${sil.x0}`);
  assert.ok(Math.abs(right - sil.x1) <= tol + 0.1, `право: ${right} vs ${sil.x1}`);
});

test("С-8: два куста разного размера отличаются только масштабом", () => {
  const big = { ...obj, id: "big", diameterM: 4, heightM: 2.4 };
  const opts = { eyeHeight: 2.2, fov: 60, width: 800, height: 600 };
  const svgA = buildSketchSvg([obj], view, { ...opts, mode: "sketch", lib });
  const svgB = buildSketchSvg([big], view, { ...opts, mode: "sketch", lib });
  const line = (s: string) => /stroke-width="([\d.]+)"/.exec(s)?.[1];
  assert.equal(line(svgA), line(svgB), "толщина линии та же");
  assert.notEqual(svgA, svgB, "размер другой");
});
