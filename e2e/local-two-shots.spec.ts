import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";
import { PNG } from "pngjs";

/** Локальный сценарий: второй снимок добавляется в уже распознанный план.
 *  Запуск: LOCAL_REF=1 npx playwright test e2e/local-two-shots.spec.ts
 *  В CI пропускается (личные снимки лежат вне репозитория). */
const DIR = path.join(process.env.HOME || "", "projects", "sad-testdata");
const P1 = path.join(DIR, "IMG_0999.PNG");
const P2 = path.join(DIR, "IMG_1001.PNG");
const enabled = process.env.LOCAL_REF === "1" && fs.existsSync(P1) && fs.existsSync(P2);

test("второй снимок, добавленный позже, включает дорожки и здания", async ({ page }) => {
  test.skip(!enabled, "нет LOCAL_REF=1 или локальных снимков");
  test.setTimeout(120_000);
  await page.goto("/#/");
  await page.getByRole("button", { name: "Новый план" }).click();
  await page.locator("label.slot").nth(0).locator('input[type="file"]').setInputFiles(P1);
  await expect(page.getByText("Снимок растений добавлен")).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByText(/Сетка найдена: шаг/)).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.locator(".stat-line")).not.toContainText("дорожек");

  // возвращаемся на шаг 1 и добавляем второй снимок в уже созданный план
  await page.getByRole("button", { name: "Назад" }).click();
  await page.getByRole("button", { name: "Назад" }).click();
  await page.locator("label.slot").nth(1).locator('input[type="file"]').setInputFiles(P2);
  await expect(page.getByText("Снимок зданий и дорожек добавлен")).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByText(/Сетка найдена: шаг/)).toBeVisible();
  await expect(page.locator(".align-card")).toHaveCount(0); // одинаковые снимки — автосовмещение
  await page.getByRole("button", { name: "Дальше" }).click();

  // объекты пересчитаны: появились дорожки и здания со второго снимка
  await expect(page.locator(".stat-line")).toContainText(/дорожек [1-9]/);
  await expect(page.locator(".stat-line")).toContainText("зданий 2");
});

test("совмещение срабатывает при обратном порядке тапов", async ({ page }) => {
  test.skip(!enabled, "нет LOCAL_REF=1 или локальных снимков");
  test.setTimeout(120_000);
  // второй снимок меньшего размера — включится ручное совмещение
  const baseImg = PNG.sync.read(fs.readFileSync(P2));
  const w = Math.round(baseImg.width * 0.7);
  const h = Math.round(baseImg.height * 0.7);
  const small = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    const sy = Math.min(baseImg.height - 1, Math.floor(y / 0.7));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(baseImg.width - 1, Math.floor(x / 0.7));
      const si = (sy * baseImg.width + sx) * 4;
      const di = (y * w + x) * 4;
      small.data[di] = baseImg.data[si]!;
      small.data[di + 1] = baseImg.data[si + 1]!;
      small.data[di + 2] = baseImg.data[si + 2]!;
      small.data[di + 3] = baseImg.data[si + 3]!;
    }
  }
  fs.mkdirSync("test-results", { recursive: true });
  const scaled = path.join("test-results", "other-scaled.png");
  fs.writeFileSync(scaled, PNG.sync.write(small));

  await page.goto("/#/");
  await page.getByRole("button", { name: "Новый план" }).click();
  await page.locator("label.slot").nth(0).locator('input[type="file"]').setInputFiles(P1);
  await expect(page.getByText("Снимок растений добавлен")).toBeVisible();
  await page.locator("label.slot").nth(1).locator('input[type="file"]').setInputFiles(scaled);
  await expect(page.locator(".align-card")).toBeVisible({ timeout: 15000 });

  // сначала правый снимок, затем левый — должно завершиться без третьего тапа
  const otherBtn = page.getByRole("button", { name: "Отметить ту же точку на снимке зданий и дорожек" });
  const plantsBtn = page.getByRole("button", { name: "Отметить точку на снимке растений" });
  const bo = await otherBtn.boundingBox();
  const bp = await plantsBtn.boundingBox();
  if (!bo || !bp) throw new Error("нет миниатюр совмещения");
  await otherBtn.click({ position: { x: bo.width * 0.4, y: bo.height * 0.3 } });
  await plantsBtn.click({ position: { x: bp.width * 0.35, y: bp.height * 0.25 } });
  await expect(page.getByRole("button", { name: "Совместить снимки", exact: true })).toBeEnabled();
  await page.getByRole("button", { name: "Совместить снимки", exact: true }).click();
  await expect(page.locator(".align-card")).toHaveCount(0);
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByText(/Сетка найдена: шаг/)).toBeVisible();
  await expect(page.locator(".align-ghost")).toBeVisible(); // на шаге 2 видно совмещение
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.locator(".stat-line")).toContainText(/дорожек [1-9]/);
  await expect(page.locator(".stat-line")).toContainText("зданий 2");
});

test("повторное совмещение пересчитывает объекты", async ({ page }) => {
  test.skip(!enabled, "нет LOCAL_REF=1 или локальных снимков");
  test.setTimeout(120_000);
  const baseImg = PNG.sync.read(fs.readFileSync(P2));
  const w = Math.round(baseImg.width * 0.7);
  const h = Math.round(baseImg.height * 0.7);
  const small = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    const sy = Math.min(baseImg.height - 1, Math.floor(y / 0.7));
    for (let x = 0; x < w; x++) {
      const sx = Math.min(baseImg.width - 1, Math.floor(x / 0.7));
      const si = (sy * baseImg.width + sx) * 4;
      const di = (y * w + x) * 4;
      small.data[di] = baseImg.data[si]!;
      small.data[di + 1] = baseImg.data[si + 1]!;
      small.data[di + 2] = baseImg.data[si + 2]!;
      small.data[di + 3] = baseImg.data[si + 3]!;
    }
  }
  fs.mkdirSync("test-results", { recursive: true });
  const scaled = path.join("test-results", "other-scaled-redo.png");
  fs.writeFileSync(scaled, PNG.sync.write(small));

  await page.goto("/#/");
  await page.getByRole("button", { name: "Новый план" }).click();
  await page.locator("label.slot").nth(0).locator('input[type="file"]').setInputFiles(P1);
  await expect(page.getByText("Снимок растений добавлен")).toBeVisible();
  await page.locator("label.slot").nth(1).locator('input[type="file"]').setInputFiles(scaled);
  await expect(page.locator(".align-card")).toBeVisible({ timeout: 20000 });
  const otherBtn = page.getByRole("button", { name: "Отметить ту же точку на снимке зданий и дорожек" });
  const plantsBtn = page.getByRole("button", { name: "Отметить точку на снимке растений" });
  const bo = await otherBtn.boundingBox();
  const bp = await plantsBtn.boundingBox();
  if (!bo || !bp) throw new Error("нет миниатюр совмещения");
  await otherBtn.click({ position: { x: bo.width * 0.2, y: bo.height * 0.2 } });
  await plantsBtn.click({ position: { x: bp.width * 0.2, y: bp.height * 0.2 } });
  await page.getByRole("button", { name: "Совместить снимки", exact: true }).click();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByText(/Сетка найдена: шаг/)).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.locator(".stat-line")).toContainText("дорожек");

  const getPaths = async () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open("garden-sketch");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const all = await new Promise<any[]>((res, rej) => {
        const tx = db.transaction("projects").objectStore("projects").getAll();
        tx.onsuccess = () => res(tx.result);
        tx.onerror = () => rej(tx.error);
      });
      const p = all[0];
      return { align: p.align, paths: (p.objects ?? []).filter((o: any) => o.kind === "path").map((o: any) => [Number(o.cxM.toFixed(2)), Number(o.cyM.toFixed(2))]) };
    });
  const before = await getPaths();

  await page.getByRole("button", { name: "Назад" }).click();
  await page.getByRole("button", { name: "Назад" }).click();
  await expect(page.getByRole("button", { name: "Совместить снимки заново" })).toBeVisible();
  await page.getByRole("button", { name: "Совместить снимки заново" }).click();
  await expect(page.locator(".align-card")).toBeVisible();
  const bo2 = await otherBtn.boundingBox();
  const bp2 = await plantsBtn.boundingBox();
  await otherBtn.click({ position: { x: bo2!.width * 0.3, y: bo2!.height * 0.3 } });
  await plantsBtn.click({ position: { x: bp2!.width * 0.6, y: bp2!.height * 0.6 } });
  await page.getByRole("button", { name: "Совместить снимки", exact: true }).click();
  await expect(page.locator(".align-card")).toHaveCount(0);
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByText(/Сетка найдена: шаг/)).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.locator(".stat-line")).toContainText("дорожек");
  const after = await getPaths();
  expect(JSON.stringify(after.paths)).not.toBe(JSON.stringify(before.paths));
});

test("автосовмещение по сеткам важнее ручных точек", async ({ page }) => {
  test.skip(!enabled, "нет LOCAL_REF=1 или локальных снимков");
  test.setTimeout(90_000);
  await page.goto("/#/");
  await page.getByRole("button", { name: "Новый план" }).click();
  await page.locator("label.slot").nth(0).locator('input[type="file"]').setInputFiles(P1);
  await expect(page.getByText("Снимок растений добавлен")).toBeVisible();
  await page.locator("label.slot").nth(1).locator('input[type="file"]').setInputFiles(P2);
  await expect(page.getByText("Снимок зданий и дорожек добавлен")).toBeVisible();
  await page.waitForTimeout(1200);
  await page.getByRole("button", { name: "Совместить снимки заново" }).click();
  await expect(page.locator(".align-card")).toBeVisible();
  const pb = page.getByRole("button", { name: "Отметить точку на снимке растений" });
  const ob = page.getByRole("button", { name: "Отметить ту же точку на снимке зданий и дорожек" });
  const bp = await pb.boundingBox();
  const bo = await ob.boundingBox();
  await pb.click({ position: { x: bp!.width * 0.2, y: bp!.height * 0.2 } });
  await ob.click({ position: { x: bo!.width * 0.6, y: bo!.height * 0.6 } });
  await page.getByRole("button", { name: "Совместить снимки", exact: true }).click();
  await expect(page.locator(".align-card")).toHaveCount(0);
  await page.waitForTimeout(400);
  const getAlign = async () =>
    page.evaluate(async () => {
      const db = await new Promise<IDBDatabase>((res, rej) => {
        const r = indexedDB.open("garden-sketch");
        r.onsuccess = () => res(r.result);
        r.onerror = () => rej(r.error);
      });
      const all = await new Promise<any[]>((res, rej) => {
        const tx = db.transaction("projects").objectStore("projects").getAll();
        tx.onsuccess = () => res(tx.result);
        tx.onerror = () => rej(tx.error);
      });
      return all[0].align;
    });
  const manual = await getAlign();
  await page.reload();
  await page.waitForTimeout(1200);
  const auto = await getAlign();
  expect(auto.k).toBeCloseTo(1, 2);
  expect(Math.abs(auto.ax1 - auto.ax2 * auto.k)).toBeLessThan(2);
  expect(
    Math.abs(auto.ax1 - auto.ax2 * auto.k - (manual.ax1 - manual.ax2 * manual.k)),
  ).toBeGreaterThan(10);
});
