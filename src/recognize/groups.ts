import type { Ring } from "./rings.js";

/**
 * «Круг в круге»: если центры двух колец почти совпадают, это одно растение
 * в разном возрасте — внутренний круг «сейчас», внешний «взрослое».
 * Допуск — 20% внешнего радиуса (архитектура: 15–20%).
 */
export interface PlantGroup {
  x: number;
  y: number;
  /** внешний круг — взрослое растение */
  outer: Ring;
  /** внутренний круг — «сейчас» */
  inner?: Ring;
}

export function groupConcentric(rings: Ring[], tolerance = 0.2): PlantGroup[] {
  const sorted = [...rings].sort((a, b) => b.diameterPx - a.diameterPx);
  const used = new Array<boolean>(sorted.length).fill(false);
  const groups: PlantGroup[] = [];

  for (let i = 0; i < sorted.length; i++) {
    if (used[i]) continue;
    const outer = sorted[i]!;
    used[i] = true;
    const outerR = outer.diameterPx / 2;
    let best = -1;
    let bestDist = Infinity;
    for (let j = i + 1; j < sorted.length; j++) {
      if (used[j]) continue;
      const inner = sorted[j]!;
      if (inner.diameterPx >= outer.diameterPx) continue;
      const d = Math.hypot(inner.x - outer.x, inner.y - outer.y);
      if (d <= outerR * tolerance && d < bestDist) {
        bestDist = d;
        best = j;
      }
    }
    const g: PlantGroup = { x: outer.x, y: outer.y, outer };
    if (best >= 0) {
      used[best] = true;
      g.inner = sorted[best];
    }
    groups.push(g);
  }
  return groups;
}
