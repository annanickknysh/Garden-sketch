import type { ImageLike } from "../grid/detect.js";

/** Точка контура в пикселях снимка. */
export interface Pt {
  x: number;
  y: number;
}

/** Замкнутая область плана: пруд (заливка) или дорожка/настил (полоса между линиями). */
export interface ShapeRegion {
  polygon: Pt[];
  /** площадь в пикселях снимка */
  areaPx: number;
  centroid: Pt;
  /** ширина полосы (для дорожек), пиксели */
  widthPx: number;
  confidence: number;
  /** дорожка найдена как залитая полоса, а не как замкнутый контур */
  filled?: boolean;
}

interface Comp {
  id: number;
  area: number;
  sx: number;
  sy: number;
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  touchesBorder: boolean;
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

function labelMask(
  mask: Uint8Array,
  w: number,
  h: number,
  minArea: number,
): { labels: Int32Array; comps: Comp[] } {
  const labels = new Int32Array(w * h);
  const stack = new Int32Array(w * h);
  const comps: Comp[] = [];
  let next = 0;

  for (let i = 0; i < w * h; i++) {
    if (!mask[i] || labels[i]) continue;
    next++;
    const seed = i;
    let sp = 0;
    stack[sp++] = seed;
    labels[seed] = next;
    let area = 0;
    let minX = w;
    let minY = h;
    let maxX = -1;
    let maxY = -1;
    let touches = false;
    while (sp > 0) {
      const p = stack[--sp]!;
      const y = (p / w) | 0;
      const x = p - y * w;
      area++;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) touches = true;
      if (x > 0 && mask[p - 1] && !labels[p - 1]) {
        labels[p - 1] = next;
        stack[sp++] = p - 1;
      }
      if (x < w - 1 && mask[p + 1] && !labels[p + 1]) {
        labels[p + 1] = next;
        stack[sp++] = p + 1;
      }
      if (y > 0 && mask[p - w] && !labels[p - w]) {
        labels[p - w] = next;
        stack[sp++] = p - w;
      }
      if (y < h - 1 && mask[p + w] && !labels[p + w]) {
        labels[p + w] = next;
        stack[sp++] = p + w;
      }
    }
    if (area >= minArea) {
      comps.push({
        id: next,
        area,
        sx: seed % w,
        sy: (seed / w) | 0,
        minX,
        minY,
        maxX,
        maxY,
        touchesBorder: touches,
      });
    }
  }
  return { labels, comps };
}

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

function rdpOpen(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 3) return pts;
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop()!;
    const p = pts[a]!;
    const q = pts[b]!;
    const dx = q.x - p.x;
    const dy = q.y - p.y;
    const len = Math.hypot(dx, dy) || 1;
    let maxD = -1;
    let idx = -1;
    for (let i = a + 1; i < b; i++) {
      const r = pts[i]!;
      const d = Math.abs((r.x - p.x) * dy - (r.y - p.y) * dx) / len;
      if (d > maxD) {
        maxD = d;
        idx = i;
      }
    }
    if (maxD > eps && idx > 0) {
      keep[idx] = 1;
      stack.push([a, idx], [idx, b]);
    }
  }
  const res: Pt[] = [];
  for (let i = 0; i < pts.length; i++) if (keep[i]) res.push(pts[i]!);
  return res;
}

/** Упрощение замкнутого контура (алгоритм Дугласа — Пекера). */
export function simplifyClosed(pts: Pt[], eps: number): Pt[] {
  if (pts.length < 5) return pts;
  let far = 0;
  let fd = -1;
  for (let i = 1; i < pts.length; i++) {
    const d = (pts[i]!.x - pts[0]!.x) ** 2 + (pts[i]!.y - pts[0]!.y) ** 2;
    if (d > fd) {
      fd = d;
      far = i;
    }
  }
  if (far < 2 || far > pts.length - 2) return rdpOpen(pts, eps);
  const a = rdpOpen(pts.slice(0, far + 1), eps);
  const b = rdpOpen([...pts.slice(far), pts[0]!], eps);
  return [...a.slice(0, -1), ...b.slice(0, -1)];
}

function perimeter(poly: Pt[]): number {
  let p = 0;
  for (let i = 0; i < poly.length; i++) {
    const a = poly[i]!;
    const b = poly[(i + 1) % poly.length]!;
    p += Math.hypot(b.x - a.x, b.y - a.y);
  }
  return p;
}

function polygonCentroid(poly: Pt[]): Pt {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p.x;
    y += p.y;
  }
  return { x: x / poly.length, y: y / poly.length };
}

function closeMask(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const dil = dilate(mask, w, h, r);
  return erode(dil, w, h, r);
}

function dilate(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(mask);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      for (let dy = -r; dy <= r; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          out[yy * w + xx] = 1;
        }
      }
    }
  }
  return out;
}

function erode(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  const out = new Uint8Array(mask);
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      if (!mask[y * w + x]) continue;
      for (let dy = -r; dy <= r && out[y * w + x]; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) {
          out[y * w + x] = 0;
          break;
        }
        for (let dx = -r; dx <= r; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w || !mask[yy * w + xx]) {
            out[y * w + x] = 0;
            break;
          }
        }
      }
    }
  }
  return out;
}

/**
 * Пруд: голубая заливка. Связные области голубого → контур (упрощённый).
 */
export function detectWater(img: ImageLike, minAreaPx = 250): ShapeRegion[] {
  const { width: w, height: h, data } = img;
  const mask = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4]!;
    const g = data[i * 4 + 1]!;
    const b = data[i * 4 + 2]!;
    const a = data[i * 4 + 3]!;
    if (a > 64 && b > r + 25 && b > g - 10 && b > 100) mask[i] = 1;
  }
  const closed = closeMask(mask, w, h, 1);
  const { labels, comps } = labelMask(closed, w, h, minAreaPx);
  const out: ShapeRegion[] = [];
  for (const c of comps) {
    const raw = traceBoundary((x, y) => labels[y * w + x] === c.id, w, h, c.sx, c.sy);
    if (raw.length < 8) continue;
    const polygon = simplifyClosed(raw, 1.5);
    if (polygon.length < 3) continue;
    out.push({
      polygon,
      areaPx: c.area,
      centroid: polygonCentroid(polygon),
      widthPx: Math.sqrt(c.area),
      confidence: 0.9,
    });
  }
  return out.sort((a, b) => b.areaPx - a.areaPx);
}

/**
 * Дорожки и настилы: охристые (песочно-рыжие) линии. Регион — замкнутая
 * светлая область внутри охристого контура. Ширина полосы ≈ 2·площадь/периметр.
 */
export function detectPaths(img: ImageLike, minAreaPx = 400): ShapeRegion[] {
  const { width: w, height: h, data } = img;
  const ink = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) {
    const r = data[i * 4]!;
    const g = data[i * 4 + 1]!;
    const b = data[i * 4 + 2]!;
    const a = data[i * 4 + 3]!;
    if (a > 64 && r > b + 40 && r > g + 10 && r > 120) ink[i] = 1;
  }
  const closed = closeMask(ink, w, h, 1);
  const bg = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) bg[i] = closed[i] ? 0 : 1;
  const { labels, comps } = labelMask(bg, w, h, minAreaPx);
  const out: ShapeRegion[] = [];
  for (const c of comps) {
    // внутренности региона не должны касаться края снимка, иначе это фон
    if (c.touchesBorder) continue;
    const raw = traceBoundary((x, y) => labels[y * w + x] === c.id, w, h, c.sx, c.sy);
    if (raw.length < 8) continue;
    const polygon = simplifyClosed(raw, 2);
    if (polygon.length < 3) continue;
    const per = perimeter(polygon);
    const width = per > 0 ? (2 * c.area) / per : 0;
    out.push({
      polygon,
      areaPx: c.area,
      centroid: polygonCentroid(polygon),
      widthPx: width,
      confidence: width < 3 ? 0.4 : 0.85,
    });
  }

  // Дорожки бывают нарисованы не контуром, а залитой полосой (песочная
  // заливка). Внутри такой полосы нет большого светлого «фона», поэтому
  // старый поиск замкнутых просветов её не видит. Заливку замыкаем (это
  // склеивает полосу, разрезанную линиями сетки) и берём как отдельную
  // дорожку; контуры с большим светлым нутром пропускаем — их уже нашли выше.
  const filledMask = closeMask(ink, w, h, 2);
  const filled = labelMask(filledMask, w, h, Math.max(600, Math.min(minAreaPx * 3, 2000)));
  const inside = (poly: Pt[], x: number, y: number) => {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i]!;
      const b = poly[j]!;
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) hit = !hit;
    }
    return hit;
  };
  const used = new Set<ShapeRegion>();
  for (const c of filled.comps) {
    if (c.area < 1500) continue;
    const raw = traceBoundary(
      (x, y) => filled.labels[y * w + x] === c.id,
      w,
      h,
      c.sx,
      c.sy,
    );
    if (raw.length < 8) continue;
    const polygon = simplifyClosed(raw, 2);
    if (polygon.length < 3) continue;
    const holes = out.filter((r) => inside(polygon, r.centroid.x, r.centroid.y));
    const holeArea = holes.reduce((s, r) => s + r.areaPx, 0);
    if (holeArea > c.area * 0.5) continue; // это контур, а не заливка
    for (const h of holes) used.add(h);
    const per = perimeter(polygon);
    const width = per > 0 ? (2 * c.area) / per : 0;
    out.push({
      polygon,
      areaPx: c.area,
      centroid: polygonCentroid(polygon),
      widthPx: width,
      confidence: 0.85,
      filled: true,
    });
  }
  return out.filter((r) => !used.has(r)).sort((a, b) => b.areaPx - a.areaPx);
}
