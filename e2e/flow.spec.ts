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
});
