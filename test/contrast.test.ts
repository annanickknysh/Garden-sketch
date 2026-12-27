import assert from "node:assert/strict";
import test from "node:test";
import fs from "node:fs";

/** WCAG 2.x контраст текста (UI-3): токены из app.css против фонов */
function lum(hex: string): number {
  let h = hex.replace("#", "");
  if (h.length === 3) h = h.split("").map((c) => c + c).join("");
  const rgb = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255);
  const v = rgb.map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * v[0]! + 0.7152 * v[1]! + 0.0722 * v[2]!;
}

function contrast(a: string, b: string): number {
  const la = lum(a);
  const lb = lum(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
}

test("контраст токенов app.css не ниже 4.5:1", () => {
  const css = fs.readFileSync("app/src/app.css", "utf8");
  const tok: Record<string, string> = {};
  for (const m of css.matchAll(/--([\w-]+):\s*(#[0-9a-fA-F]{3,6})\s*;/g)) tok[m[1]!] = m[2]!;
  for (const k of ["bg", "surface", "ink", "muted", "accent", "accent-ink", "warn", "danger", "accent-soft"]) {
    assert.ok(tok[k], `нет токена --${k}`);
  }
  const pairs: [string, string][] = [
    ["ink", "bg"], ["ink", "surface"], ["ink", "accent-soft"],
    ["muted", "bg"], ["muted", "surface"], ["muted", "accent-soft"],
    ["accent", "bg"], ["accent", "surface"], ["accent", "accent-soft"],
    ["accent-ink", "accent"],
    ["warn", "bg"], ["warn", "surface"], ["warn", "accent-soft"],
    ["danger", "bg"], ["danger", "surface"], ["danger", "accent-soft"],
  ];
  for (const [fg, bg] of pairs) {
    const r = contrast(tok[fg]!, tok[bg]!);
    assert.ok(r >= 4.5, `${fg} на ${bg}: ${r.toFixed(2)} < 4.5`);
  }
});

test("аудит компонентов: текстовые цвета задаются токенами (кроме #fff на акценте)", () => {
  const files = ["app/src/app.css", "app/src/routes/PlanView.svelte"];
  const literal: { file: string; line: number; color: string }[] = [];
  for (const f of files) {
    const lines = fs.readFileSync(f, "utf8").split("\n");
    lines.forEach((line, i) => {
      const m = line.match(/^\s*color:\s*(#[0-9a-fA-F]{3,6})\s*;/);
      if (m && m[1]!.toLowerCase() !== "#fff" && m[1]!.toLowerCase() !== "#ffffff") {
        literal.push({ file: f, line: i + 1, color: m[1]! });
      }
    });
  }
  assert.deepEqual(literal, [], `хардкод текстового цвета: ${JSON.stringify(literal)}`);
});
