import assert from "node:assert/strict";
import test from "node:test";
import { buildScene } from "../app/src/lib/volumes.ts";

const base = {
  confidence: 1,
  kind: "building",
  type: "building",
  heightM: 3,
  heightConfirmed: true,
  cxM: 0,
  cyM: 0,
  cxPx: 0,
  cyPx: 0,
  diameterPx: 0,
  diameterM: 0,
};
type P = { x: number; y: number };
const bld = (id: string, pts: [number, number][], h = 3): any => ({
  ...base,
  id,
  heightM: h,
  polygonM: pts.map((p) => ({ x: p[0], y: p[1] })),
  polygonPx: [],
});
const plant = (id: string, x: number, y: number, r = 1, type = "bush"): any => ({
  ...base,
  id,
  kind: "plant",
  type,
  heightM: 1.2,
  cxM: x,
  cyM: y,
  diameterM: r * 2,
});
const view = (opts: Partial<any> = {}): any => ({
  from: { x: 0, y: 30 },
  to: { x: 0, y: 0 },
  depthM: 60,
  age: "adult",
  eyeH: 2.2,
  fov: 60,
  ...opts,
});

test("длинная стена делится на участки: куст за стеной не поверх неё (Т-6.2, С-2)", () => {
  const objs = [
    bld("wall", [[-10, 15], [10, 15], [10, 15.2], [-10, 15.2]], 3),
    plant("behind", 8, 14),
    plant("front", 8, 16),
  ];
  const sc = buildScene(objs, view(), { eyeHeight: 2.2, fov: 60 });
  const walls = sc.faces.filter((f) => f.id === "wall" && !f.pick);
  assert.ok(walls.length > 5, `стена должна делиться: ${walls.length}`);
  const iBehind = sc.faces.findIndex((f) => f.id === "behind");
  const iFront = sc.faces.findIndex((f) => f.id === "front");
  // часть стены возле куста за стеной должна быть нарисована позже него
  const wallNearBehind = Math.max(
    ...sc.faces.map((f, i) => (f.id === "wall" && !f.pick && f.d < sc.faces[iBehind]!.d ? i : -1)),
  );
  assert.ok(wallNearBehind > iBehind, "сегмент стены после куста за стеной");
  // сегмент стены перед кустом «front» (дальше него) — раньше куста
  const wallBehindFront = Math.min(
    ...sc.faces.map((f, i) => (f.id === "wall" && !f.pick && f.d > sc.faces[iFront]!.d ? i : i + 1e9)),
  );
  assert.ok(wallBehindFront < iFront, "сегмент стены перед кустом нарисован раньше куста");
});

test("настил и дом на нём: настил рисуется раньше дома (С-5)", () => {
  const deck = bld("deck", [[0, 10], [6, 10], [6, 16], [0, 16]], 0.35);
  const house = bld("house", [[2, 12], [4, 12], [4, 14], [2, 14]], 3);
  const sc = buildScene([deck, house], view(), { eyeHeight: 2.2, fov: 60 });
  const lastDeck = Math.max(...sc.faces.map((f, i) => (f.id === "deck" && !f.pick ? i : -1)));
  const firstHouse = sc.faces.findIndex((f) => f.id === "house" && !f.pick);
  assert.ok(firstHouse > lastDeck, "настил (плоский) раньше дома");
  const kinds = new Set(sc.faces.filter((f) => f.id === "deck" && !f.pick).map((f) => f.kind));
  assert.deepEqual([...kinds], ["platform"]);
});

test("здание с внутренним углом: куст во дворике между стенами (С-3)", () => {
  const l = bld(
    "lhouse",
    [[0, 10], [8, 10], [8, 12], [2, 12], [2, 18], [0, 18]],
    3,
  );
  const bush = plant("bush", 4, 15);
  const sc = buildScene([l, bush], view({ from: { x: 4, y: 30 } }), { eyeHeight: 2.2, fov: 60 });
  const iBush = sc.faces.findIndex((f) => f.id === "bush");
  const before = sc.faces.slice(0, iBush).some((f) => f.id === "lhouse" && !f.pick);
  const after = sc.faces.slice(iBush + 1).some((f) => f.id === "lhouse" && !f.pick);
  assert.ok(before && after, "часть стен раньше куста, часть — позже");
});

test("объект за границей глубины не рисуется (Т-6.2)", () => {
  const far = plant("far", 0, 5);
  const near = plant("near", 0, 25);
  const sc = buildScene([far, near], view({ depthM: 8 }), { eyeHeight: 2.2, fov: 60 });
  const ids = sc.faces.map((f) => f.id);
  assert.ok(ids.includes("near"));
  assert.ok(!ids.includes("far"));
});
