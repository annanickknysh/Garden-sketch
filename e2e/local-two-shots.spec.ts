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
  await page.locator('input[type="file"]').nth(0).setInputFiles(P1);
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByText(/Сетка найдена: шаг/)).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.locator(".stat-line")).not.toContainText("дорожек");

  // возвращаемся на шаг 1 и добавляем второй снимок в уже созданный план
  await page.getByRole("button", { name: "Назад" }).click();
  await page.getByRole("button", { name: "Назад" }).click();
  await page.locator('input[type="file"]').nth(1).setInputFiles(P2);
  await expect(page.getByText("Снимок зданий и дорожек добавлен")).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByText(/Сетка найдена: шаг/)).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();

  // объекты пересчитаны: появились дорожки и здания со второго снимка
  await expect(page.locator(".stat-line")).toContainText("дорожек 5");
  await expect(page.locator(".stat-line")).toContainText("зданий 2");
});

test("совмещение срабатывает при обратном порядке тапов", async ({ page }) => {
  test.skip(!enabled, "нет LOCAL_REF=1 или локальных снимков");
  test.setTimeout(120_000);
  // второй снимок меньшего размера — включится ручное совмещение
  const src = PNG.sync.read(fs.readFileSync(P2));
  const w = Math.round(src.width * 0.7);
  const h = Math.round(src.height * 0.7);
  const small = new PNG({ width: w, height: h });
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const si = (y * src.width + x) * 4;
      const di = (y * w + x) * 4;
      small.data[di] = src.data[si]!;
      small.data[di + 1] = src.data[si + 1]!;
      small.data[di + 2] = src.data[si + 2]!;
      small.data[di + 3] = src.data[si + 3]!;
    }
  }
  fs.mkdirSync("test-results", { recursive: true });
  const scaled = path.join("test-results", "other-scaled.png");
  fs.writeFileSync(scaled, PNG.sync.write(small));

  await page.goto("/#/");
  await page.getByRole("button", { name: "Новый план" }).click();
  await page.locator('input[type="file"]').nth(0).setInputFiles(P1);
  await page.waitForTimeout(400);
  await page.locator('input[type="file"]').nth(1).setInputFiles(scaled);
  await expect(page.locator(".align-card")).toBeVisible({ timeout: 15000 });

  // сначала правый снимок, затем левый — должно завершиться без третьего тапа
  const otherBtn = page.getByRole("button", { name: "Отметить ту же точку на снимке зданий и дорожек" });
  const plantsBtn = page.getByRole("button", { name: "Отметить точку на снимке растений" });
  const bo = await otherBtn.boundingBox();
  const bp = await plantsBtn.boundingBox();
  if (!bo || !bp) throw new Error("нет миниатюр совмещения");
  await otherBtn.click({ position: { x: bo.width * 0.4, y: bo.height * 0.3 } });
  await plantsBtn.click({ position: { x: bp.width * 0.35, y: bp.height * 0.25 } });
  await expect(page.locator(".align-card")).toHaveCount(0);
});
