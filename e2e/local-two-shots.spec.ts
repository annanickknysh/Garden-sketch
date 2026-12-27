import { test, expect } from "@playwright/test";
import fs from "node:fs";
import path from "node:path";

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
