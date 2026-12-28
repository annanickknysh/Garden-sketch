import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";
import { detectRings } from "../src/recognize/rings.js";
import { detectPaths, detectWater } from "../src/recognize/regions.js";
import { detectBuildings } from "../src/recognize/buildings.js";

/** PSD-эталоны (Р-3): личные файлы Анны лежат вне репозитория; в CI тесты пропускаются */
const DIR = process.env.SAD_PSD_LAYERS || path.join(process.env.HOME || "", "projects", "sad-testdata", "psd_layers");
const layer = (name: string) => path.join(DIR, `${name}_crop.png`);

function image(name: string) {
  const p = layer(name);
  if (!fs.existsSync(p)) return null;
  const png = PNG.sync.read(fs.readFileSync(p));
  return { width: png.width, height: png.height, data: png.data };
}

test("PSD: кольца кустов — 17 из 17 (Р-3)", { skip: !image("3_Уч_Кусты") }, () => {
  const img = image("3_Уч_Кусты")!;
  assert.equal(detectRings(img).length, 17);
});

test("PSD: кольца деревьев — 13 из 13 (Р-3)", { skip: !image("3_Уч_Деревья") }, () => {
  const img = image("3_Уч_Деревья")!;
  assert.equal(detectRings(img).length, 13);
});

test("PSD: пруды — 3 контура (пруд и дорожки)", { skip: !image("Пруд") }, () => {
  const img = image("Пруд")!;
  assert.equal(detectWater(img).length, 3);
});

test("PSD: дорожки и настилы — 7 контуров + залитый настил", { skip: !image("Дорожки_И_Настилы") }, () => {
  const img = image("Дорожки_И_Настилы")!;
  assert.equal(detectPaths(img).length, 8);
});

test("PSD: здания — 4 контура без мелких скамей", { skip: !image("Здания_Стоят") }, () => {
  const img = image("Здания_Стоят")!;
  assert.equal(detectBuildings(img).length, 4);
});
