import type { ImageLike } from "../grid/detect.js";
import { simplifyClosed, type Pt } from "./regions.js";

/** Здание: замкнутая область внутри тёмных стен. */
export interface BuildingRegion {
  polygon: Pt[];
  areaPx: number;
  centroid: Pt;
  confidence: number;
}

export interface BuildingOptions {
  /** метров на пиксель: от него зависит толщина закрытия просветов (дверей) */
  mpp?: number;
  /** радиус закрытия в пикселях (если задан — mpp не используется) */
  closePx?: number;
  /** минимальная площадь, м² (по умолчанию 4) */
  minAreaM2?: number;
}

/** Быстрое расширение квадратом радиуса r: суммы в окне по строкам и столбцам. */
function dilateFast(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return mask.slice();
  const tmp = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let count = 0;
    for (let x = 0; x < Math.min(w, r + 1); x++) count += mask[row + x]!;
    for (let x = 0; x < w; x++) {
      tmp[row + x] = count > 0 ? 1 : 0;
      const add = x + r + 1;
      const rem = x - r;
      if (add < w) count += mask[row + add]!;
      if (rem >= 0) count -= mask[row + rem]!;
    }
  }
  const out = new Uint8Array(w * h);
  for (let x = 0; x < w; x++) {
    let count = 0;
    for (let y = 0; y < Math.min(h, r + 1); y++) count += tmp[y * w + x]!;
    for (let y = 0; y < h; y++) {
      out[y * w + x] = count > 0 ? 1 : 0;
      const add = y + r + 1;
      const rem = y - r;
      if (add < h) count += tmp[add * w + x]!;
      if (rem >= 0) count -= tmp[rem * w + x]!;
    }
  }
  return out;
}

function erodeFast(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return mask.slice();
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < inv.length; i++) inv[i] = mask[i] ? 0 : 1;
  const d = dilateFast(inv, w, h, r);
  for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1;
  return d;
}

function closeFast(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  return erodeFast(dilateFast(mask, w, h, r), w, h, r);
}

interface Comp {
  id: number;
  area: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  sx: number;
  sy: number;
  seedX: number;
  seedY: number;
  touches: boolean;
}

const DIRS: [number, number][] = [
  [-1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
  [1, 0],
  [1, -1],
  [0, -1],
  [-1, -1],
];

function traceBoundary(
  inside: (x: number, y: number) => boolean,
  w: number,
  h: number,
  sx: number,
  sy: number,
): Pt[] {
  const out: Pt[] = [];
  let x = sx;
  let y = sy;
  let b = 0;
  const limit = 8 * w * h;
  for (let step = 0; step < limit; step++) {
    out.push({ x, y });
    let moved = false;
    for (let k = 1; k <= 8; k++) {
      const d = (b + k) & 7;
      const nx = x + DIRS[d]![0];
      const ny = y + DIRS[d]![1];
      if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
      if (!inside(nx, ny)) continue;
      x = nx;
      y = ny;
      b = (d + 5) & 7;
      moved = true;
      break;
    }
    if (!moved) break;
    if (x === sx && y === sy) break;
  }
  return out;
}

/**
 * Здания: тёмные стены → закрытие (заделать дверные проёмы) → замкнутые
 * области внутри стен → контур (упрощённый). Вложенные области (навес внутри
 * дома) отбрасываются.
 */
export function detectBuildings(img: ImageLike, opts: BuildingOptions = {}): BuildingRegion[] {
  const { width: w, height: h, data } = img;
  const mpp = opts.mpp && opts.mpp > 0 ? opts.mpp : null;
  const closePx = opts.closePx ?? (mpp ? Math.round(0.65 / mpp) : 16);
  const r = Math.max(2, Math.min(80, closePx));
  const minAreaM2 = opts.minAreaM2 ?? 6;

  const dark = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const red = data[i * 4] ?? 0;
    const g = data[i * 4 + 1] ?? 0;
    const b = data[i * 4 + 2] ?? 0;
    const a = data[i * 4 + 3] ?? 255;
    const mx = Math.max(red, g, b);
    const mn = Math.min(red, g, b);
    if (a > 64 && mx < 120 && mx - mn < 60) dark[i] = 1;
  }
  const closed = closeFast(dark, w, h, r);
  const bg = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) bg[i] = closed[i] ? 0 : 1;

  // метки и компоненты (заодно нужны метки для обхода контура)
  const labels = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const comps: Comp[] = [];
  let next = 0;
  for (let i = 0; i < w * h; i++) {
    if (!bg[i] || labels[i]) continue;
    next++;
    const id = next;
    const seedX = i % w;
    const seedY = (i / w) | 0;
    let sp = 0;
    stack[sp++] = i;
    labels[i] = id;
    let area = 0;
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    let sx = 0;
    let sy = 0;
    let touches = false;
    while (sp > 0) {
      const p = stack[--sp]!;
      const y = (p / w) | 0;
      const x = p - y * w;
      area++;
      sx += x;
      sy += y;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true;
      if (x > 0 && bg[p - 1] && !labels[p - 1]) {
        labels[p - 1] = id;
        stack[sp++] = p - 1;
      }
      if (x < w - 1 && bg[p + 1] && !labels[p + 1]) {
        labels[p + 1] = id;
        stack[sp++] = p + 1;
      }
      if (y > 0 && bg[p - w] && !labels[p - w]) {
        labels[p - w] = id;
        stack[sp++] = p - w;
      }
      if (y < h - 1 && bg[p + w] && !labels[p + w]) {
        labels[p + w] = id;
        stack[sp++] = p + w;
      }
    }
    comps.push({ id, area, minX, minY, maxX, maxY, sx, sy, seedX, seedY, touches });
  }

  const minAreaPx = mpp ? minAreaM2 / (mpp * mpp) : 1500;
  const cands = comps.filter((c) => {
    if (c.touches) return false;
    if (c.area < minAreaPx) return false;
    const bw = c.maxX - c.minX + 1;
    const bh = c.maxY - c.minY + 1;
    const fill = c.area / (bw * bh);
    return fill >= 0.55;
  });
  // вложенные области (навес внутри дома) — убираем
  const top = cands.filter(
    (c) =>
      !cands.some(
        (o) =>
          o.id !== c.id &&
          o.area > c.area &&
          c.minX >= o.minX &&
          c.maxX <= o.maxX &&
          c.minY >= o.minY &&
          c.maxY <= o.maxY,
      ),
  );

  // соседние комнаты разделены тонкими перегородками — объединяем их,
  // если рамки раздвинуть на gapPx начинают пересекаться
  const gapPx = Math.max(6, Math.min(12, Math.round(r * 0.5)));
  const parent = top.map((_, i) => i);
  const find = (i: number): number => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]!]!;
      i = parent[i]!;
    }
    return i;
  };
  for (let i = 0; i < top.length; i++) {
    for (let j = i + 1; j < top.length; j++) {
      const a = top[i]!;
      const b = top[j]!;
      const overlap =
        a.minX - gapPx <= b.maxX &&
        b.minX - gapPx <= a.maxX &&
        a.minY - gapPx <= b.maxY &&
        b.minY - gapPx <= a.maxY;
      if (overlap) parent[find(i)] = find(j);
    }
  }
  const groups = new Map<number, Comp[]>();
  top.forEach((c, i) => {
    const k = find(i);
    const g = groups.get(k) ?? [];
    g.push(c);
    groups.set(k, g);
  });

  const out: BuildingRegion[] = [];
  for (const g of groups.values()) {
    const ids = new Set(g.map((c) => c.id));
    const area = g.reduce((s, c) => s + c.area, 0);
    // маска группы; если комнат несколько — закрываем перегородки между ними
    let mask: Uint8Array = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) mask[i] = ids.has(labels[i]!) ? 1 : 0;
    if (g.length > 1) mask = erodeFast(dilateFast(mask, w, h, gapPx + 1), w, h, gapPx + 1);
    let seedX = -1;
    let seedY = -1;
    for (let i = 0; i < w * h && seedX < 0; i++) {
      if (mask[i]) {
        seedX = i % w;
        seedY = (i / w) | 0;
      }
    }
    if (seedX < 0) continue;
    const raw = traceBoundary((x, y) => mask[y * w + x] === 1, w, h, seedX, seedY);
    if (raw.length < 8) continue;
    const polygon = simplifyClosed(raw, Math.max(2, r * 0.5));
    if (polygon.length < 3) continue;
    let sx = 0;
    let sy = 0;
    for (const c of g) {
      sx += c.sx;
      sy += c.sy;
    }
    out.push({
      polygon,
      areaPx: area,
      centroid: { x: sx / area, y: sy / area },
      confidence: 0.85,
    });
  }
  return out.sort((a, b) => b.areaPx - a.areaPx);
}
