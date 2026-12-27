import test from "node:test";
import assert from "node:assert/strict";
import { buildPictureSvg } from "../app/src/lib/sketch.ts";

const plant = (id: string, x: number, y: number): any => ({
  id,
  kind: "plant",
  type: "bush",
  heightM: 1.2,
  cxM: x,
  cyM: y,
  diameterM: 2,
});

const view = (depthM: number, fromY = 30): any => ({
  from: { x: 0, y: fromY },
  to: { x: 0, y: 0 },
  depthM,
  age: "adult",
  eyeH: 2.2,
  fov: 60,
});

const opts = (mode: "sketch" | "volumes" = "sketch"): any => ({
  eyeHeight: 2.2,
  fov: 60,
  width: 800,
  height: 600,
  mode,
});

test("С: объект за границей глубины не попадает в скетч и объёмы", () => {
  for (const mode of ["sketch", "volumes"] as const) {
    const far = plant("far", 0, 5);
    const near = plant("near", 0, 25);
    const withFar = buildPictureSvg([far, near], view(8), opts(mode));
    const onlyNear = buildPictureSvg([near], view(8), opts(mode));
    assert.equal(withFar, onlyNear, `${mode}: дальний объект не должен влиять на SVG`);
  }
});

test("С: объект внутри глубины рисуется, за глубиной — нет", () => {
  const inside = plant("inside", 0, 25);
  const outside = plant("outside", 0, 0);
  const empty = buildPictureSvg([], view(8), opts());
  assert.notEqual(buildPictureSvg([inside], view(8), opts()), empty);
  assert.equal(buildPictureSvg([outside], view(8), opts()), empty);
});

test("С: скрытый в виде объект исключается, остальные остаются", () => {
  const a = plant("a", 2, 20);
  const b = plant("b", -2, 20);
  const v = { ...view(60), hidden: ["a"] };
  assert.equal(buildPictureSvg([a, b], v, opts()), buildPictureSvg([b], v, opts()));
  assert.notEqual(buildPictureSvg([a, b], v, opts()), buildPictureSvg([], v, opts()));
});
