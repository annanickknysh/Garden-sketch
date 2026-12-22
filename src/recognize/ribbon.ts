import type { Pt } from "./regions.js";

/**
 * Лента (дорожка) вокруг осевой линии: полигон шириной width.
 * Строится смещением линии влево и вправо на half-width, с учётом изгибов.
 */
export function ribbon(line: Pt[], width: number): Pt[] {
  if (line.length < 2 || width <= 0) return [];
  const h = width / 2;
  const n = line.length;
  const dirs: { x: number; y: number }[] = [];
  for (let i = 0; i < n - 1; i++) {
    const dx = line[i + 1]!.x - line[i]!.x;
    const dy = line[i + 1]!.y - line[i]!.y;
    const len = Math.hypot(dx, dy) || 1;
    dirs.push({ x: dx / len, y: dy / len });
  }
  const left: Pt[] = [];
  const right: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const d0 = dirs[Math.max(0, i - 1)]!;
    const d1 = dirs[Math.min(dirs.length - 1, i)]!;
    let nx = -(d0.y + d1.y);
    let ny = d0.x + d1.x;
    const len = Math.hypot(nx, ny);
    if (len < 1e-6) {
      nx = -d1.y;
      ny = d1.x;
    } else {
      nx /= len;
      ny /= len;
    }
    // растяжение на изгибе (но не больше 2 раз)
    const cos = d0.x * d1.x + d0.y * d1.y;
    const scale = Math.min(2, 1 / Math.max(0.5, Math.sqrt((1 + cos) / 2)));
    left.push({ x: line[i]!.x + nx * h * scale, y: line[i]!.y + ny * h * scale });
    right.push({ x: line[i]!.x - nx * h * scale, y: line[i]!.y - ny * h * scale });
  }
  return [...left, ...right.reverse()];
}
