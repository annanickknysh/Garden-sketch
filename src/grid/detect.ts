/**
 * Поиск сетки Procreate на снимке плана.
 *
 * Сетка Procreate — тонкие серые линии одной яркости на белом листе.
 * Поэтому сначала берём «серые» пиксели (низкая цветность, средняя яркость),
 * считаем их по столбцам и строкам, затем ищем период по автокорреляции
 * профиля. Автокорреляция устойчива к лишним серым пятнам и штриховкам.
 * Все координаты — в пикселях снимка.
 */

export interface ImageLike {
  width: number;
  height: number;
  /** RGBA, 4 байта на пиксель, как у ImageData */
  data: ArrayLike<number>;
}

export interface GridDetection {
  /** средний шаг сетки в пикселях */
  cellPx: number;
  cellX: number;
  cellY: number;
  /** координата первой линии, пиксели (может быть отрицательной: линия за краем) */
  offsetX: number;
  offsetY: number;
  /** все найденные линии, пиксели */
  linesX: number[];
  linesY: number[];
  /** 0…1: доля ожидаемых линий, у которых нашёлся выраженный пик */
  confidence: number;
}

interface Options {
  /** допустимая цветность пикселя линии (max - min по RGB) */
  maxChroma?: number;
  /** диапазон яркости пикселя линии */
  minBrightness?: number;
  maxBrightness?: number;
}

const DEFAULTS: Required<Options> = {
  maxChroma: 8,
  minBrightness: 160,
  maxBrightness: 228,
};

interface Fit {
  lines: number[];
  step: number;
  offset: number;
  confidence: number;
}

/** Период профиля по автокорреляции: наименьший лаг с высокой корреляцией. */
function findPeriod(profile: ArrayLike<number>, minLag: number, maxLag: number): number | null {
  const n = profile.length;
  let mean = 0;
  for (let i = 0; i < n; i++) mean += profile[i] ?? 0;
  mean /= n;

  let maxScore = 0;
  const scores: number[] = [];
  for (let lag = minLag; lag <= maxLag; lag++) {
    let num = 0;
    let da = 0;
    let db = 0;
    for (let i = 0; i + lag < n; i++) {
      const a = (profile[i] ?? 0) - mean;
      const b = (profile[i + lag] ?? 0) - mean;
      num += a * b;
      da += a * a;
      db += b * b;
    }
    const den = Math.sqrt(da * db);
    const score = den > 0 ? num / den : 0;
    scores[lag] = score;
    if (score > maxScore) maxScore = score;
  }
  if (maxScore < 0.35) return null;

  // фундаментальный период — первый лаг, близкий к максимуму
  // (кратные периоды тоже дают высокую корреляцию, их не берём)
  const threshold = maxScore * 0.8;
  for (let lag = minLag; lag <= maxLag; lag++) {
    const s = scores[lag] ?? 0;
    if (s < threshold) continue;
    // локальный максимум, чтобы не взять соседний лаг
    if ((scores[lag - 1] ?? 0) > s || (scores[lag + 1] ?? 0) > s) continue;
    return lag;
  }
  return null;
}

/** Фаза: сдвиг, при котором сумма профиля на линиях максимальна. */
function bestPhase(profile: ArrayLike<number>, step: number): number {
  const n = profile.length;
  let bestOffset = 0;
  let bestScore = -Infinity;
  for (let off = 0; off < step; off++) {
    let score = 0;
    let count = 0;
    for (let pos = off; pos < n; pos += step) {
      score += profile[Math.round(pos)] ?? 0;
      count++;
    }
    if (count === 0) continue;
    score /= count;
    if (score > bestScore) {
      bestScore = score;
      bestOffset = off;
    }
  }
  return bestOffset;
}

/** Уточнение линий: локальный максимум в окне, затем линейная регрессия. */
function fitPeriodic(
  profile: ArrayLike<number>,
  stepGuess: number,
  phase: number,
  len: number,
): Fit | null {
  const half = Math.max(2, Math.round(stepGuess * 0.04));

  const collect = (step: number, off: number, firstK: number): number[] => {
    const out: number[] = [];
    let k = firstK;
    for (;; k++) {
      const p = off + k * step;
      if (p > len) break;
      if (p >= 0) out.push(p);
    }
    return out;
  };

  // сдвигаем фазу так, чтобы первая линия была недалеко от края
  const firstK = Math.floor((0 - phase) / stepGuess);
  const predicted = collect(stepGuess, phase, firstK);

  const refined: number[] = [];
  let hits = 0;
  for (const pos of predicted) {
    const lo = Math.max(0, Math.round(pos) - half);
    const hi = Math.min(len - 1, Math.round(pos) + half);
    let best = lo;
    let bestV = -1;
    for (let i = lo; i <= hi; i++) {
      const v = profile[i] ?? 0;
      if (v > bestV) {
        bestV = v;
        best = i;
      }
    }
    if (bestV > 0) {
      refined.push(best);
      hits++;
    }
  }
  if (refined.length < 3) return null;

  // регрессия pos_k = base + k * step по уточнённым линиям
  const n = refined.length;
  let sk = 0;
  let sp = 0;
  let sks = 0;
  let skp = 0;
  for (let k = 0; k < n; k++) {
    sk += k;
    sp += refined[k]!;
    sks += k * k;
    skp += k * refined[k]!;
  }
  const denom = n * sks - sk * sk;
  if (denom === 0) return null;
  const step = (n * skp - sk * sp) / denom;
  const base = (sp - step * sk) / n;
  if (!(step > 0)) return null;

  // все линии по уточнённой формуле
  const firstIndex = Math.ceil((0 - base) / step);
  const all: number[] = [];
  for (let k = firstIndex; ; k++) {
    const p = base + k * step;
    if (p > len) break;
    if (p >= 0) all.push(p);
  }
  if (all.length < 3) return null;

  let maxCount = 0;
  for (let i = 0; i < profile.length; i++) maxCount = Math.max(maxCount, profile[i] ?? 0);
  const confidence = maxCount > 0 ? hits / all.length : 0;
  return { lines: all, step, offset: base, confidence };
}

export function detectGrid(img: ImageLike, opts: Options = {}): GridDetection | null {
  const cfg = { ...DEFAULTS, ...opts };
  const { width: w, height: h, data } = img;
  const vCount = new Float32Array(w);
  const hCount = new Float32Array(h);
  for (let y = 0; y < h; y++) {
    const row = y * w * 4;
    for (let x = 0; x < w; x++) {
      const i = row + x * 4;
      const r = data[i] ?? 0;
      const g = data[i + 1] ?? 0;
      const b = data[i + 2] ?? 0;
      const max = Math.max(r, g, b);
      const min = Math.min(r, g, b);
      if (max - min > cfg.maxChroma) continue;
      const mean = (r + g + b) / 3;
      if (mean < cfg.minBrightness || mean > cfg.maxBrightness) continue;
      vCount[x] = (vCount[x] ?? 0) + 1;
      hCount[y] = (hCount[y] ?? 0) + 1;
    }
  }

  const minLag = Math.max(24, Math.round(Math.min(w, h) / 60));
  const maxLag = Math.min(1000, Math.round(Math.max(w, h) / 3.2));

  const vStep = findPeriod(vCount, minLag, maxLag);
  const hStep = findPeriod(hCount, minLag, maxLag);
  if (!vStep || !hStep) return null;

  const v = fitPeriodic(vCount, vStep, bestPhase(vCount, vStep), w);
  const hz = fitPeriodic(hCount, hStep, bestPhase(hCount, hStep), h);
  if (!v || !hz) return null;

  // шаги по X и Y у квадратной сетки должны совпадать (допуск 3%)
  const cellPx = (v.step + hz.step) / 2;
  if (Math.abs(v.step - hz.step) / cellPx > 0.03) return null;

  let maxV = 0;
  let maxH = 0;
  for (let i = 0; i < w; i++) maxV = Math.max(maxV, vCount[i] ?? 0);
  for (let i = 0; i < h; i++) maxH = Math.max(maxH, hCount[i] ?? 0);

  // уверенность — сколько линий реально попало в выраженные пики профиля
  const hitFraction = (lines: number[], profile: ArrayLike<number>, maxCount: number): number => {
    if (lines.length === 0 || maxCount <= 0) return 0;
    let hit = 0;
    for (const pos of lines) {
      const i = Math.round(pos);
      const v = Math.max(
        profile[Math.max(0, i - 1)] ?? 0,
        profile[i] ?? 0,
        profile[Math.min(profile.length - 1, i + 1)] ?? 0,
      );
      if (v >= maxCount * 0.3) hit++;
    }
    return hit / lines.length;
  };
  // сетка должна покрывать лист: минимум 4 линии в каждом направлении
  if (v.lines.length < 4 || hz.lines.length < 4) return null;

  const confidence = Math.min(
    hitFraction(v.lines, vCount, maxV),
    hitFraction(hz.lines, hCount, maxH),
  );
  if (confidence < 0.6) return null;

  return {
    cellPx,
    cellX: v.step,
    cellY: hz.step,
    offsetX: v.offset,
    offsetY: hz.offset,
    linesX: v.lines,
    linesY: hz.lines,
    confidence,
  };
}

/** Метров в пикселе при известном размере клетки. */
export function metersPerPixel(grid: GridDetection, cellMeters: number): number {
  return cellMeters / grid.cellPx;
}

/** Расстояние в метрах между двумя точками снимка (пиксели). */
export function pixelDistanceMeters(
  a: { x: number; y: number },
  b: { x: number; y: number },
  mpp: number,
): number {
  return Math.hypot(b.x - a.x, b.y - a.y) * mpp;
}
