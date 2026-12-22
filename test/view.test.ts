import { test } from "node:test";
import assert from "node:assert/strict";
import {
  makeCamera,
  projectPoint,
  focalPx,
  isDrawn,
  type ViewSpec,
  type Vec3,
} from "../src/geometry/view.js";

// Эталоны плана тестирования: картинка 3200 × 2400, угол 60°, глаза 1,6 м,
// горизонт посередине, F = 2771,3.
const base: ViewSpec = {
  from: { x: 0, y: 0 },
  to: { x: 0, y: 10 },
  eyeHeight: 1.6,
  fovDeg: 60,
  width: 3200,
  height: 2400,
  depth: 20,
};

function proj(spec: ViewSpec, p: Vec3) {
  const cam = makeCamera(spec);
  const r = projectPoint(p, cam);
  assert.ok(r, "точка должна проецироваться");
  return r;
}

function near(actual: number, expected: number, tol = 0.05, msg = "") {
  assert.ok(Math.abs(actual - expected) <= tol, `${msg} ожидалось ${expected}, получено ${actual}`);
}

test("F = 2771,28 при W = 3200 и угле 60°", () => {
  near(focalPx(3200, 60), 2771.28, 0.01);
});

test("М-1: основание точки (0;10;0), взгляд на север", () => {
  const r = proj(base, { x: 0, y: 10, z: 0 });
  near(r.u, 1600.0, undefined, "u");
  near(r.v, 1643.4, undefined, "v");
});

test("М-2: верх куста 2 м в точке (0;10;2)", () => {
  const r = proj(base, { x: 0, y: 10, z: 2 });
  near(r.u, 1600.0, undefined, "u");
  near(r.v, 1089.1, undefined, "v");
});

test("М-3: тот же куст вдвое дальше (0;20;0)", () => {
  const r = proj(base, { x: 0, y: 20, z: 0 });
  near(r.u, 1600.0, undefined, "u");
  near(r.v, 1421.7, undefined, "v");
});

test("М-4: точка на уровне глаз лежит на горизонте", () => {
  const r = proj(base, { x: 3, y: 7, z: 1.6 });
  near(r.u, 2787.7, undefined, "u");
  near(r.v, 1200.0, undefined, "v");
});

test("М-5: взгляд на восток — юг справа", () => {
  const r = proj({ ...base, to: { x: 10, y: 0 } }, { x: 10, y: -2, z: 0 });
  near(r.u, 2154.3, undefined, "u");
  near(r.v, 1643.4, undefined, "v");
});

test("М-6: взгляд по диагонали (2;1) → (8;9)", () => {
  const r = proj({ ...base, from: { x: 2, y: 1 }, to: { x: 8, y: 9 } }, { x: 5, y: 10, z: 3 });
  near(r.u, 676.2, undefined, "u");
  near(r.v, 768.9, undefined, "v");
});

test("М-7: край угла обзора — край картинки", () => {
  const s = 10 * Math.tan((30 * Math.PI) / 180);
  const r = proj(base, { x: s, y: 10, z: 0 });
  near(r.u, 3200.0, 0.2, "u");
  near(r.v, 1643.4, undefined, "v");
});

test("М-8: цилиндр 1,5 м на 10 м — высота 554,3, в 20 м — 277,1", () => {
  const cam = makeCamera(base);
  const top10 = projectPoint({ x: 0, y: 10, z: 2 }, cam)!;
  const bot10 = projectPoint({ x: 0, y: 10, z: 0 }, cam)!;
  near(bot10.v - top10.v, 554.3, 0.2, "высота 2 м на 10 м");
  const cam20 = makeCamera({ ...base, from: { x: 0, y: 0 }, to: { x: 0, y: 20 } });
  const top20 = projectPoint({ x: 0, y: 20, z: 2 }, cam20)!;
  const bot20 = projectPoint({ x: 0, y: 20, z: 0 }, cam20)!;
  near(bot20.v - top20.v, 277.1, 0.2, "высота 2 м на 20 м");
  // Ширина цилиндра по кроне 1,5 м: 1,5 × 2771,28 / 10 = 415,7.
  // В документе плана указано 416,9 — расхождение вынесено в открытые вопросы.
  const width = (1.5 * cam.F) / 10;
  near(width, 415.7, 0.1, "ширина кроны 1,5 м на 10 м");
});

test("М-9: вертикальные рёбра остаются вертикальными", () => {
  for (const to of [{ x: 0, y: 10 }, { x: 8, y: 9 }, { x: -5, y: 3 }]) {
    const cam = makeCamera({ ...base, from: { x: 2, y: 1 }, to });
    // точка в 5 м впереди по взгляду и на 1 м правее
    const x = cam.from.x + cam.dir.x * 5 + cam.right.x * 1;
    const y = cam.from.y + cam.dir.y * 5 + cam.right.y * 1;
    const a = projectPoint({ x, y, z: 0 }, cam)!;
    const b = projectPoint({ x, y, z: 3 }, cam)!;
    assert.ok(a && b);
    near(a.u, b.u, 1e-9, "вертикаль");
    assert.ok(a.v > b.v, "верх выше низа");
  }
});

test("М-11: точки за глазом не проецируются", () => {
  const cam = makeCamera(base);
  assert.equal(projectPoint({ x: 0, y: -1, z: 0 }, cam), null);
  assert.equal(projectPoint({ x: 0, y: 0, z: 0 }, cam), null);
});

test("М-12: объект у границы глубины: ближе — рисуется, дальше — нет", () => {
  const cam = makeCamera({ ...base, depth: 20 });
  assert.equal(isDrawn(19.9, cam), true);
  assert.equal(isDrawn(20.5, cam), false);
  // объект у самого глаза (ближний край 0,5 м) тоже рисуется
  assert.equal(isDrawn(0.5, cam), true);
});

test("М-10: параллельные линии сходятся в точке на горизонте", () => {
  const cam = makeCamera(base);
  const a = projectPoint({ x: 1, y: 5, z: 0 }, cam)!;
  const b = projectPoint({ x: 1, y: 15, z: 0 }, cam)!;
  // Направление линии на картинке: продолжить до v = v0 (горизонт).
  const k = (cam.v0 - a.v) / (b.v - a.v);
  const uAtHorizon = a.u + (b.u - a.u) * k;
  // Параллельная ей линия x = 3 должна сойтись туда же.
  const c = projectPoint({ x: 3, y: 5, z: 0 }, cam)!;
  const d = projectPoint({ x: 3, y: 15, z: 0 }, cam)!;
  const k2 = (cam.v0 - c.v) / (d.v - c.v);
  const uAtHorizon2 = c.u + (d.u - c.u) * k2;
  near(uAtHorizon, 1600.0, 0.05, "точка схода");
  near(uAtHorizon2, 1600.0, 0.05, "точка схода второй линии");
});
