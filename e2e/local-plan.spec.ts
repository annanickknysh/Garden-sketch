import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";
import fs from "node:fs";
import path from "node:path";

/**
 * Локальные эталоны скетча (P2): запускается только вручную с LOCAL_REF=1.
 * Исходный план и эталоны — вне репозитория (~/projects/sad-testdata), в CI тест пропускается.
 *
 *   LOCAL_REF=1 LOCAL_PLAN=~/projects/sad-testdata/TEST_all.png \
 *   npx playwright test e2e/local-plan.spec.ts
 *
 * Первый запуск создаёт эталон ref/sketch-<имя>.png; следующие — сверяют попиксельно
 * (допуск 0.2% различающихся пикселей).
 */
const PLAN = process.env.LOCAL_PLAN
  ? path.resolve(process.env.LOCAL_PLAN)
  : path.join(process.env.HOME || "", "projects", "sad-testdata", "TEST_all.png");
const REF_DIR = process.env.LOCAL_REF_DIR || path.join(process.env.HOME || "", "projects", "sad-testdata", "ref");
const enabled = process.env.LOCAL_REF === "1" && fs.existsSync(PLAN);

test("локальный эталон: реальный план → скетч PNG и попиксельная сверка", async ({ page }) => {
  test.skip(!enabled, "нет LOCAL_REF=1 или локального плана");
  test.setTimeout(240_000);
  await page.goto("/#/");
  await page.getByRole("button", { name: "Новый план" }).click();
  await page.locator('input[type="file"]').first().setInputFiles(PLAN);
  await expect(page.getByRole("img", { name: "Снимок растений" })).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByText(/Сетка найдена: шаг/)).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByRole("heading", { name: "Что распознано" })).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByRole("heading", { name: "Типы и высоты" })).toBeVisible();

  // подтверждаем высоты всех распознанных объектов (план может быть большим)
  for (let i = 0; i < 150; i++) {
    const ok = page.getByRole("button", { name: "Высота верна" });
    if (!(await ok.count())) break;
    await ok.click();
    const done = page.locator(".s4-panel").getByRole("button", { name: "Готово", exact: true });
    if (await done.count()) await done.click();
  }
  await page.getByRole("button", { name: "Дальше" }).click();

  await expect(page.getByRole("heading", { name: "Откуда смотрим" })).toBeVisible();
  const b = await page.locator(".s5-plan svg").first().boundingBox();
  if (!b) throw new Error("нет плана на шаге 5");
  await page.mouse.click(b.x + b.width * 0.25, b.y + b.height * 0.75);
  await page.mouse.click(b.x + b.width * 0.65, b.y + b.height * 0.3);
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByRole("heading", { name: "Объёмы" })).toBeVisible();
  await page.getByRole("button", { name: "Дальше: скетч" }).click();
  await expect(page.getByRole("heading", { name: "Скетч" })).toBeVisible();

  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Сохранить PNG" }).click();
  const download = await dl;
  fs.mkdirSync(REF_DIR, { recursive: true });
  const name = path.basename(PLAN).replace(/\.[^.]+$/, "");
  const refFile = path.join(REF_DIR, `sketch-${name}.png`);
  const gotFile = path.join(REF_DIR, `sketch-${name}.latest.png`);
  await download.saveAs(gotFile);
  const got = PNG.sync.read(fs.readFileSync(gotFile));
  expect(got.width).toBe(3200);
  expect(got.height).toBe(2400);

  if (!fs.existsSync(refFile)) {
    fs.copyFileSync(gotFile, refFile);
    console.log(`эталон создан: ${refFile}`);
    return;
  }
  const ref = PNG.sync.read(fs.readFileSync(refFile));
  expect([ref.width, ref.height]).toEqual([got.width, got.height]);
  let diff = 0;
  for (let i = 0; i < ref.data.length; i += 4) {
    if (
      Math.abs(ref.data[i]! - got.data[i]!) > 8 ||
      Math.abs(ref.data[i + 1]! - got.data[i + 1]!) > 8 ||
      Math.abs(ref.data[i + 2]! - got.data[i + 2]!) > 8
    ) diff++;
  }
  const ratio = diff / (got.width * got.height);
  console.log(`пикселей отличается: ${diff} (${(ratio * 100).toFixed(2)}%)`);
  expect(ratio).toBeLessThan(0.002);
});
