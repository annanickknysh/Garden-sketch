import { test, expect } from "@playwright/test";
import { PNG } from "pngjs";
import fs from "node:fs";
import path from "node:path";

/** Синтетический план: сетка 100 px и 4 кольца — без личных данных Анны */
function makePlan(file: string) {
  const W = 900;
  const H = 700;
  const png = new PNG({ width: W, height: H });
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      png.data[i] = 255;
      png.data[i + 1] = 255;
      png.data[i + 2] = 255;
      png.data[i + 3] = 255;
    }
  }
  for (let x = 50; x < W; x += 100) {
    for (let y = 0; y < H; y++) {
      const i = (y * W + x) * 4;
      png.data[i] = 200;
      png.data[i + 1] = 200;
      png.data[i + 2] = 200;
    }
  }
  for (let y = 50; y < H; y += 100) {
    for (let x = 0; x < W; x++) {
      const i = (y * W + x) * 4;
      png.data[i] = 200;
      png.data[i + 1] = 200;
      png.data[i + 2] = 200;
    }
  }
  const rings = [
    [250, 200, 45],
    [500, 220, 38],
    [350, 480, 52],
    [650, 450, 60],
  ];
  for (const [cx, cy, r] of rings) {
    for (let y = cy - r - 3; y <= cy + r + 3; y++) {
      for (let x = cx - r - 3; x <= cx + r + 3; x++) {
        if (Math.abs(Math.hypot(x - cx, y - cy) - r) < 3.5) {
          const i = (y * W + x) * 4;
          png.data[i] = 47;
          png.data[i + 1] = 93;
          png.data[i + 2] = 58;
        }
      }
    }
  }
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, PNG.sync.write(png));
  return file;
}

test("поток: снимок → сетка 100 px → распознаны 4 растения", async ({ page }) => {
  const fixture = makePlan(path.join("test-results", "synthetic-plan.png"));
  await page.goto("/#/");
  await page.getByRole("button", { name: "Новый план" }).click();
  await expect(page.getByRole("heading", { name: "Снимки плана" })).toBeVisible();
  await page.locator('input[type="file"]').first().setInputFiles(fixture);
  await expect(page.getByRole("img", { name: "Снимок растений" })).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByRole("heading", { name: "Масштаб и север" })).toBeVisible();
  await expect(page.getByText("Сетка найдена: шаг 100 px · 2 м в клетке")).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByRole("heading", { name: "Что распознано" })).toBeVisible();
  await expect(page.locator(".stat-line")).toContainText("растений 4");

  // из любого шага плана — сразу к списку планов
  await page.getByRole("button", { name: "К планам" }).click();
  await expect(page.getByRole("heading", { name: "Скетч сада" })).toBeVisible();
});

test("поток 4→7: высоты → вид → объёмы → скетч и PNG", async ({ page }) => {
  const fixture = makePlan(path.join("test-results", "synthetic-plan-7.png"));
  await page.goto("/#/");
  await page.getByRole("button", { name: "Новый план" }).click();
  await page.locator('input[type="file"]').first().setInputFiles(fixture);
  await expect(page.getByRole("img", { name: "Снимок растений" })).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByText("Сетка найдена: шаг 100 px · 2 м в клетке")).toBeVisible();
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.locator(".stat-line")).toContainText("растений 4");

  // шаг 4: подтвердить высоты всех четырёх растений
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByRole("heading", { name: "Типы и высоты" })).toBeVisible();
  for (let i = 0; i < 4; i++) {
    await page.getByRole("button", { name: "Высота верна" }).click();
    await page.locator(".s4-panel").getByRole("button", { name: "Готово", exact: true }).click();
  }
  await expect(page.locator(".stat-line")).toContainText("все высоты подтверждены");
  await page.getByRole("button", { name: "Дальше" }).click();

  // шаг 5: две точки — откуда и куда смотрим
  await expect(page.getByRole("heading", { name: "Откуда смотрим" })).toBeVisible();
  const svg5 = page.locator(".s5-plan svg").first();
  const b = await svg5.boundingBox();
  if (!b) throw new Error("нет плана на шаге 5");
  await page.mouse.click(b.x + b.width * 0.3, b.y + b.height * 0.75);
  await page.mouse.click(b.x + b.width * 0.65, b.y + b.height * 0.3);
  await page.getByRole("button", { name: "Дальше" }).click();

  // шаг 6: объёмы построены
  await expect(page.getByRole("heading", { name: "Объёмы" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Объёмы участка в перспективе" })).toBeVisible();
  await page.getByRole("button", { name: "Дальше: скетч" }).click();

  // шаг 7: виды, скетч, сохранение PNG в план и на диск
  await expect(page.getByRole("heading", { name: "Скетч" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Сохранить PNG" })).toBeVisible();
  const dl = page.waitForEvent("download");
  await page.getByRole("button", { name: "Сохранить PNG" }).click();
  const download = await dl;
  expect(download.suggestedFilename()).toMatch(/^sketch-.*\.png$/);
  await expect(page.getByTestId("sketch-meta")).toContainText("3200 × 2400");

  // «Новый вид» с шага 7: возврат на шаг 5, новый вид добавляется, прежний остаётся
  await page.getByRole("button", { name: "+ Новый вид" }).click();
  await expect(page.getByRole("heading", { name: "Откуда смотрим" })).toBeVisible();
  const b2 = await page.locator(".s5-plan svg").first().boundingBox();
  if (!b2) throw new Error("нет плана на шаге 5 (новый вид)");
  await page.mouse.click(b2.x + b2.width * 0.45, b2.y + b2.height * 0.8);
  await page.mouse.click(b2.x + b2.width * 0.7, b2.y + b2.height * 0.2);
  await page.getByRole("button", { name: "Дальше" }).click();
  await expect(page.getByRole("heading", { name: "Объёмы" })).toBeVisible();
  await page.getByRole("button", { name: "Дальше: скетч" }).click();
  await expect(page.getByRole("heading", { name: "Скетч" })).toBeVisible();
  await expect(page.locator(".s7-view")).toHaveCount(2);
  await expect(page.locator(".s7-view").nth(0).getByLabel("Название вида")).toHaveValue("Вид 1");
  await expect(page.locator(".s7-view").nth(1).getByLabel("Название вида")).toHaveValue("Вид 2");
});
