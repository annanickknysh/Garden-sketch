import type { ImageLike } from "../grid/detect.js";

/**
 * Распознавание растений на снимке плана: зелёные кольца.
 *
 * Идея из архитектуры: растение — замкнутая область внутри контура.
 * Поэтому ищем не «зелёные компоненты» (касающиеся круги сливаются), а
 * светлые области, со всех сторон окружённые зелёной линией. Внутренность
 * каждого кольца изолирована, даже если кольца касаются друг друга.
 *
 * Шаги: маска зелёного → морфологическое закрытие (заделать просветы
 * линии) → связные области фона → отбор замкнутых (не касающихся края)
 * круглых областей → измерение внутреннего и внешнего радиуса по лучам,
 * диаметр берётся по середине линии.
 */

export interface Ring {
  /** центр, пиксели снимка */
  x: number;
  y: number;
  /** диаметр по середине линии, пиксели */
  diameterPx: number;
  /** 0…1 */
  confidence: number;
}

export interface RingOptions {
  /** радиус морфологического закрытия, пиксели (по умолчанию 2) */
  closeRadius?: number;
  minDiameterPx?: number;
  maxDiameterPx?: number;
  minFill?: number;
  minAspect?: number;
  /** максимальное относительное отклонение радиуса по лучам */
  maxRadiusSpread?: number;
}

const DEFAULTS: Required<RingOptions> = {
  closeRadius: 2,
  minDiameterPx: 10,
  maxDiameterPx: 400,
  minFill: 0.55,
  minAspect: 0.75,
  maxRadiusSpread: 0.08,
};

function isGreen(r: number, g: number, b: number): boolean {
  return g > r + 20 && g > b + 15 && g < 220;
}

/** Зелёная маска. */
export function greenMask(img: ImageLike): Uint8Array {
  const { width: w, height: h, data } = img;
  const m = new Uint8Array(w * h);
  for (let y = 0, p = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++, i += 4) {
      if (isGreen(data[i] ?? 0, data[i + 1] ?? 0, data[i + 2] ?? 0)) m[p] = 1;
    }
  }
  return m;
}

/** Квадратное морфологическое размытие (максимум) радиуса r. */
function dilateSquare(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return mask.slice();
  const tmp = new Uint8Array(w * h);
  const out = new Uint8Array(w * h);
  // по строкам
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
  // по столбцам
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

/** Квадратная эрозия (минимум) радиуса r. */
function erodeSquare(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return mask.slice();
  const inv = new Uint8Array(w * h);
  for (let i = 0; i < inv.length; i++) inv[i] = mask[i] ? 0 : 1;
  const d = dilateSquare(inv, w, h, r);
  for (let i = 0; i < d.length; i++) d[i] = d[i] ? 0 : 1;
  return d;
}

/** Закрытие: дилатация + эрозия (заделывает узкие просветы линии). */
export function closeMask(mask: Uint8Array, w: number, h: number, r: number): Uint8Array {
  if (r <= 0) return mask;
  return erodeSquare(dilateSquare(mask, w, h, r), w, h, r);
}

interface Component {
  label: number;
  area: number;
  minX: number;
  maxX: number;
  minY: number;
  maxY: number;
  sx: number;
  sy: number;
}

/** Связные области фона (4-связность) и всё, что нужно для отбора. */
function components(bg: Uint8Array, w: number, h: number): { comps: Component[]; border: Set<number> } {
  const seen = new Int32Array(w * h); // 0 — не посещали, иначе номер области
  const comps: Component[] = [];
  const border = new Set<number>();
  const stack = new Int32Array(w * h);
  let nextLabel = 0;
  for (let start = 0; start < w * h; start++) {
    if (!bg[start] || seen[start]) continue;
    nextLabel++;
    const label = nextLabel;
    const c: Component = {
      label,
      area: 0,
      minX: w,
      maxX: -1,
      minY: h,
      maxY: -1,
      sx: 0,
      sy: 0,
    };
    let top = 0;
    stack[top++] = start;
    seen[start] = label;
    while (top > 0) {
      const p = stack[--top]!;
      const y = Math.floor(p / w);
      const x = p - y * w;
      c.area++;
      c.sx += x;
      c.sy += y;
      if (x < c.minX) c.minX = x;
      if (x > c.maxX) c.maxX = x;
      if (y < c.minY) c.minY = y;
      if (y > c.maxY) c.maxY = y;
      if (x === 0 || y === 0 || x === w - 1 || y === h - 1) border.add(label);
      if (x > 0) {
        const q = p - 1;
        if (bg[q] && !seen[q]) {
          seen[q] = label;
          stack[top++] = q;
        }
      }
      if (x < w - 1) {
        const q = p + 1;
        if (bg[q] && !seen[q]) {
          seen[q] = label;
          stack[top++] = q;
        }
      }
      if (y > 0) {
        const q = p - w;
        if (bg[q] && !seen[q]) {
          seen[q] = label;
          stack[top++] = q;
        }
      }
      if (y < h - 1) {
        const q = p + w;
        if (bg[q] && !seen[q]) {
          seen[q] = label;
          stack[top++] = q;
        }
      }
    }
    comps.push(c);
  }
  return { comps, border };
}

/** Тёмная маска: чёрные линии плана (чан, отдельные контуры). */
export function darkMask(img: ImageLike): Uint8Array {
  const { width: w, height: h, data } = img;
  const m = new Uint8Array(w * h);
  for (let y = 0, p = 0, i = 0; y < h; y++) {
    for (let x = 0; x < w; x++, p++, i += 4) {
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      if (r < 90 && g < 90 && b < 90 && Math.abs(r - g) < 35 && Math.abs(g - b) < 35) m[p] = 1;
    }
  }
  return m;
}

/** Поиск зелёных колец на снимке. */
export function detectRings(img: ImageLike, opts: RingOptions = {}): Ring[] {
  const cfg = { ...DEFAULTS, ...opts };
  return detectRingsWithMask(img, closeMask(greenMask(img), img.width, img.height, cfg.closeRadius), cfg);
}

/** Поиск чёрных кругов (Т-4.2: чёрный круг — чан). */
export function detectBlackRings(img: ImageLike, opts: RingOptions = {}): Ring[] {
  const cfg = { ...DEFAULTS, ...opts };
  return detectRingsWithMask(img, closeMask(darkMask(img), img.width, img.height, cfg.closeRadius), cfg);
}

function detectRingsWithMask(img: ImageLike, mask: Uint8Array, cfg: Required<RingOptions>): Ring[] {
  const { width: w, height: h } = img;
  const bg = new Uint8Array(w * h);
  for (let i = 0; i < bg.length; i++) bg[i] = mask[i] ? 0 : 1;
  const { comps, border } = components(bg, w, h);

  const rings: Ring[] = [];

  for (const c of comps) {
    if (border.has(c.label)) continue;
    if (c.area < 30) continue;
    const bw = c.maxX - c.minX + 1;
    const bh = c.maxY - c.minY + 1;
    const aspect = Math.min(bw, bh) / Math.max(bw, bh);
    if (aspect < cfg.minAspect) continue;
    const fill = c.area / (bw * bh);
    if (fill < cfg.minFill) continue;

    const cx = c.sx / c.area;
    const cy = c.sy / c.area;

    // Толщина линии: по 24 лучам от центра находим первую линию и меряем её.
    const rays = 24;
    const thicknesses: number[] = [];
    const radii: number[] = [];
    for (let k = 0; k < rays; k++) {
      const a = (2 * Math.PI * k) / rays;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let t = 1.5;
      const lim = Math.max(bw, bh) / 2 + 20;
      while (t < lim) {
        const x = Math.round(cx + dx * t);
        const y = Math.round(cy + dy * t);
        if (x < 0 || y < 0 || x >= w || y >= h) break;
        if (mask[y * w + x]) break;
        t++;
      }
      // идём сквозь линию до выхода в фон
      let s = t;
      while (s < t + 25) {
        const x = Math.round(cx + dx * s);
        const y = Math.round(cy + dy * s);
        if (x < 0 || y < 0 || x >= w || y >= h) break;
        if (!mask[y * w + x]) break;
        s++;
      }
      const thickness = s - t;
      if (thickness > 0 && thickness <= 12) {
        thicknesses.push(thickness);
        radii.push(t);
      }
    }
    thicknesses.sort((a, b) => a - b);
    const t = thicknesses.length >= rays / 3 ? thicknesses[Math.floor(thicknesses.length / 2)]! : 2;

    // Диаметр по середине линии: внутренний размер (bbox области) + толщина линии.
    const diameter = (bw + bh) / 2 + t;
    if (diameter < cfg.minDiameterPx || diameter > cfg.maxDiameterPx) continue;

    // равномерность радиуса по лучам: у неровного/огрызочного кольца выше
    let spread = 0;
    if (radii.length >= 4) {
      const mean = radii.reduce((a, b) => a + b, 0) / radii.length;
      const vr = radii.reduce((a, b) => a + (b - mean) * (b - mean), 0) / radii.length;
      spread = Math.sqrt(vr) / Math.max(1, mean);
    }
    const confidence = Math.max(
      0,
      Math.min(1, aspect * Math.min(1, fill / 0.75) * Math.max(0, 1 - spread / 0.35)),
    );
    rings.push({ x: cx, y: cy, diameterPx: diameter, confidence });
  }

  return rings.sort((a, b) => b.diameterPx - a.diameterPx);
}

/** Диаметр в метрах по масштабу. */
export function diameterMeters(diameterPx: number, mpp: number): number {
  return diameterPx * mpp;
}


/**
 * Незамкнутые кольца: контур с просветом. Замкнутую область внутри такого
 * кольца найти нельзя, поэтому опора — точка в центре кольца (её рисует
 * автор плана). От точки пускаем 72 луча и ищем линию; если она есть почти
 * по всем направлениям, но с просветом — это кольцо-кандидат, приложение
 * его предлагает, а вы решаете (уверенность всегда ниже 0,6).
 */
export function detectOpenRings(img: ImageLike, opts: RingOptions = {}): Ring[] {
  const cfg = { ...DEFAULTS, ...opts };
  const { width: w, height: h } = img;
  const mask = greenMask(img);

  // точки в центре: маленькие зелёные компоненты
  const seen = new Uint8Array(w * h);
  const stack = new Int32Array(w * h);
  const dots: { x: number; y: number }[] = [];
  for (let start = 0; start < w * h; start++) {
    if (!mask[start] || seen[start]) continue;
    let top = 0;
    stack[top++] = start;
    seen[start] = 1;
    let area = 0;
    let sx = 0;
    let sy = 0;
    let minX = w;
    let maxX = -1;
    let minY = h;
    let maxY = -1;
    while (top > 0) {
      const p = stack[--top]!;
      const y = (p / w) | 0;
      const x = p - y * w;
      area++;
      sx += x;
      sy += y;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
      for (let dy = -1; dy <= 1; dy++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (!dx && !dy) continue;
          const xx = x + dx;
          const yy = y + dy;
          if (xx < 0 || yy < 0 || xx >= w || yy >= h) continue;
          const q = yy * w + xx;
          if (mask[q] && !seen[q]) {
            seen[q] = 1;
            stack[top++] = q;
          }
        }
      }
    }
    const bw = maxX - minX + 1;
    const bh = maxY - minY + 1;
    if (area >= 4 && area <= 80 && bw <= 14 && bh <= 14 && Math.min(bw, bh) / Math.max(bw, bh) >= 0.6) {
      dots.push({ x: sx / area, y: sy / area });
    }
  }

  const found: Ring[] = [];
  const angles = 72;
  const maxR = Math.min(240, Math.max(w, h) / 3);

  for (const dot of dots) {
    // луч: первая зелёная линия на расстоянии от точки
    const hits: { a: number; r: number; t: number }[] = [];
    for (let k = 0; k < angles; k++) {
      const a = (2 * Math.PI * k) / angles;
      const dx = Math.cos(a);
      const dy = Math.sin(a);
      let r = 4;
      let run = 0;
      let startR = 0;
      for (; r < maxR; r++) {
        const x = Math.round(dot.x + dx * r);
        const y = Math.round(dot.y + dy * r);
        if (x < 0 || y < 0 || x >= w || y >= h) break;
        if (mask[y * w + x]) {
          if (!run) startR = r;
          run++;
        } else if (run) {
          break;
        }
      }
      if (run >= 1 && run <= 16) hits.push({ a, r: startR, t: run });
    }
    if (hits.length < angles * 0.45) continue;
    const rs = hits.map((z) => z.r).sort((a, b) => a - b);
    const radius = rs[Math.floor(rs.length / 2)]!;
    const ts = hits.map((z) => z.t).sort((a, b) => a - b);
    const thickness = ts[Math.floor(ts.length / 2)]!;
    const diameter = 2 * (radius + thickness / 2);
    if (diameter < cfg.minDiameterPx || diameter > cfg.maxDiameterPx) continue;

    // покрытие окружности радиусом radius (допуск ±2 px)
    const tol = Math.max(2, Math.round(radius * 0.08));
    let covered = 0;
    for (let k = 0; k < angles; k++) {
      const a = (2 * Math.PI * k) / angles;
      let ok = false;
      for (let r = radius - tol; r <= radius + tol && !ok; r++) {
        const x = Math.round(dot.x + Math.cos(a) * r);
        const y = Math.round(dot.y + Math.sin(a) * r);
        if (x >= 0 && y >= 0 && x < w && y < h && mask[y * w + x]) ok = true;
      }
      if (ok) covered++;
    }
    const coverage = covered / angles;
    if (coverage < 0.7 || coverage > 0.985) continue;

    found.push({
      x: dot.x,
      y: dot.y,
      diameterPx: diameter,
      // незамкнутое кольцо — всегда предложение: ниже порога 0,6
      confidence: Math.min(0.55, coverage * 0.6),
    });
  }
  return found;
}
