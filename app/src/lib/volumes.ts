/**
 * Шаг 6 «Объёмы»: примитивы в линейной перспективе.
 *
 * Формулы — из архитектуры (ядро, geometry/view.ts): u = W/2 + F*s/d,
 * v = v0 + F*(h - z)/d. Здесь только геометрия объёмов и порядок отрисовки:
 * кубы/призмы — по контуру, цилиндры/конусы — по кольцам, дорожки и газон —
 * плоскость на земле с обрезкой по глубине. Рисуем дальние → ближние.
 */
import { makeCamera, projectPoint, toCameraSpace, type Camera } from "@garden-sketch/core";
import type { PlanObject, ViewConfig } from "./db";
import { defaultTypeFor, typeInfo } from "./types";
import { resolveView, dist } from "./view";

export const EYE_MIN = 0.5;
export const EYE_MAX = 10;
export const EYE_DEFAULT = 1.6;
export const FOV_MIN = 30;
export const FOV_MAX = 90;
export const FOV_DEFAULT = 60;
export const IMG_W = 800;
export const IMG_H = 600;

export type Pt = { x: number; y: number };

export interface S6Face {
  id: string;
  kind: "ground" | "volume";
  pts: Pt[];
  fill: string;
  stroke: string;
  /** контурные линии поверх заливки (кольца, верх призмы) */
  lines?: Pt[][];
  /** ближнее расстояние до объекта, метры */
  d: number;
  /** порядок отрисовки: меньше — раньше */
  order: number;
}

export interface S6Big {
  id: string;
  label: string;
  share: number;
}

export interface S6Scene {
  faces: S6Face[];
  big: S6Big | null;
  horizon: number;
  width: number;
  height: number;
}

function hull(points: Pt[]): Pt[] {
  const pts = points.slice().sort((a, b) => a.x - b.x || a.y - b.y);
  if (pts.length < 3) return pts;
  const cross = (o: Pt, a: Pt, b: Pt): number =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const lower: Pt[] = [];
  for (const p of pts) {
    while (lower.length >= 2 && cross(lower[lower.length - 2]!, lower[lower.length - 1]!, p) <= 0)
      lower.pop();
    lower.push(p);
  }
  const upper: Pt[] = [];
  for (let i = pts.length - 1; i >= 0; i--) {
    const p = pts[i]!;
    while (upper.length >= 2 && cross(upper[upper.length - 2]!, upper[upper.length - 1]!, p) <= 0)
      upper.pop();
    upper.push(p);
  }
  lower.pop();
  upper.pop();
  return lower.concat(upper);
}

function bbox(pts: Pt[]): { x0: number; y0: number; x1: number; y1: number; area: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const p of pts) {
    x0 = Math.min(x0, p.x);
    y0 = Math.min(y0, p.y);
    x1 = Math.max(x1, p.x);
    y1 = Math.max(y1, p.y);
  }
  return { x0, y0, x1, y1, area: Math.max(0, x1 - x0) * Math.max(0, y1 - y0) };
}

/** высота объекта с учётом режима «сейчас / взрослые» */
export function objHeight(o: PlanObject, age: "now" | "adult"): number {
  const adult = o.heightM ?? typeInfo(o.type ?? defaultTypeFor(o)).height;
  if (age === "now") return o.heightNowM ?? adult;
  return adult;
}

/** точка в кадре по мировым координатам (x — восток, y — север) */
const world = (planX: number, planY: number): Pt => ({ x: planX, y: -planY });

function ring(cx: number, cy: number, r: number, n = 32): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return out;
}

/** обрезка полигона на земле по глубине (0.15 … depth) в пространстве камеры */
function clipGround(poly: Pt[], cam: Camera): Pt[] | null {
  const near = 0.15;
  let pts = poly.map((p) => {
    const c = toCameraSpace({ x: p.x, y: p.y, z: 0 }, cam);
    return { d: c.d, s: c.s };
  });
  const clip = (input: { d: number; s: number }[], limit: number, keepD: (d: number) => boolean) => {
    const out: { d: number; s: number }[] = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i]!;
      const b = input[(i + 1) % input.length]!;
      const inA = keepD(a.d);
      const inB = keepD(b.d);
      if (inA) out.push(a);
      if (inA !== inB) {
        const tt = (limit - a.d) / (b.d - a.d);
        out.push({ d: a.d + (b.d - a.d) * tt, s: a.s + (b.s - a.s) * tt });
      }
    }
    return out;
  };
  pts = clip(pts, near, (d) => d >= near);
  if (pts.length < 3) return null;
  pts = clip(pts, cam.depth, (d) => d <= cam.depth);
  if (pts.length < 3) return null;
  return pts.map((q) => ({
    x: cam.width / 2 + (cam.F * q.s) / q.d,
    y: cam.v0 + (cam.F * cam.eyeHeight) / q.d,
  }));
}

const NEAR = 0.15;
type DS = { d: number; s: number };

function toDS(p: Pt, cam: Camera): DS {
  const c = toCameraSpace({ x: p.x, y: p.y, z: 0 }, cam);
  return { d: c.d, s: c.s };
}

function dsToScreen(q: DS, z: number, cam: Camera): Pt {
  return {
    x: cam.width / 2 + (cam.F * q.s) / q.d,
    y: cam.v0 + (cam.F * (cam.eyeHeight - z)) / q.d,
  };
}

/** обрезка полигона в пространстве камеры: оставить minD <= d <= maxD */
function clipDS(poly: DS[], minD: number, maxD: number): DS[] {
  const clip = (input: DS[], limit: number, keep: (d: number) => boolean): DS[] => {
    const out: DS[] = [];
    for (let i = 0; i < input.length; i++) {
      const a = input[i]!;
      const b = input[(i + 1) % input.length]!;
      const inA = keep(a.d);
      const inB = keep(b.d);
      if (inA) out.push(a);
      if (inA !== inB) {
        const tt = (limit - a.d) / (b.d - a.d);
        out.push({ d: a.d + (b.d - a.d) * tt, s: a.s + (b.s - a.s) * tt });
      }
    }
    return out;
  };
  let pts = clip(poly, minD, (d) => d >= minD);
  if (pts.length < 3) return [];
  pts = clip(pts, maxD, (d) => d <= maxD);
  return pts;
}

function groundFill(type: string): string {
  switch (type) {
    case "grass":
      return "#eaf3e2";
    case "path":
      return "#f4ecdc";
    case "pond":
      return "#dcebf5";
    default:
      return "#eef1ee";
  }
}

export function buildScene(
  objects: PlanObject[],
  view: ViewConfig,
  opts: { eyeHeight: number; fov: number; width?: number; height?: number },
): S6Scene {
  const width = opts.width ?? IMG_W;
  const height = opts.height ?? IMG_H;
  const hidden = new Set(view.hidden ?? []);
  const pts = resolveView(view, objects);
  const wf = world(pts.from.x, pts.from.y);
  const wt = world(pts.to.x, pts.to.y);
  const cam = makeCamera({
    from: wf,
    to: wt,
    eyeHeight: opts.eyeHeight,
    fovDeg: opts.fov,
    width,
    height,
    depth: view.depthM,
  });

  const faces: S6Face[] = [];
  const cover = new Map<string, { share: number; label: string }>();

  const eye = { x: pts.from.x, y: pts.from.y };

  for (const o of objects) {
    if (hidden.has(o.id)) continue;
    const type = o.type ?? defaultTypeFor(o);
    const label = typeInfo(type).label;
    const isPoly = !!(o.polygonM && o.polygonM.length > 2);

    // мир: x — восток, y — север (в плане y вниз → инвертируем)
    const polyW: Pt[] = isPoly ? o.polygonM!.map((q) => world(q.x, q.y)) : [];
    const centerW = world(o.cxM, o.cyM);
    const r = o.diameterM / 2;

    let near: number;
    let groundPts: Pt[];
    if (isPoly) {
      groundPts = polyW;
      near = Math.min(...polyW.map((p) => dist(eye, { x: p.x, y: -p.y })));
    } else {
      groundPts = ring(centerW.x, centerW.y, r);
      near = dist(eye, { x: o.cxM, y: o.cyM }) - r;
    }
    // объект рисуется целиком, если ближний край ближе глубины (Т-6.2)
    if (!(near < view.depthM)) continue;

    const h = Math.max(0.05, objHeight(o, view.age));
    const groundPlane = type === "path" || type === "grass" || type === "pond";

    const pushFace = (f: S6Face) => {
      faces.push(f);
      // долю кадра считаем только по объёмам: дорожка/газон не «закрывают» вид
      if (f.kind !== "volume") return;
      const b = bbox(f.pts);
      const share = Math.min(1, b.area / (width * height));
      const cur = cover.get(o.id);
      if (!cur || share > cur.share) cover.set(o.id, { share, label });
    };

    if (groundPlane) {
      const clipped = clipGround(groundPts, cam);
      if (!clipped || clipped.length < 3) continue;
      pushFace({
        id: o.id,
        kind: "ground",
        pts: clipped,
        fill: groundFill(type),
        stroke: type === "pond" ? "#8fb3c9" : "#c9c2b3",
        d: near,
        order: 0,
      });
      continue;
    }

    const circle = !isPoly;
    const ringW = circle ? ring(centerW.x, centerW.y, r, 32) : polyW;
    // основание, обрезанное по ближней плоскости (объект у самого глаза)
    const baseCS = clipDS(ringW.map((p) => toDS(p, cam)), NEAR, 1e6);
    if (baseCS.length < 3) continue;

    const hullOf = (zLo: number, zHi: number): { pts: Pt[]; lines: Pt[][] } | null => {
      const lo = baseCS.map((q) => dsToScreen(q, zLo, cam));
      const hi = baseCS.map((q) => dsToScreen(q, zHi, cam));
      const hp = hull(lo.concat(hi));
      if (hp.length < 3) return null;
      return { pts: hp, lines: [[...hi, hi[0]!]] };
    };

    if (type === "conifer") {
      // конус: кольцо основания + вершина
      const apex = projectPoint({ x: centerW.x, y: centerW.y, z: h }, cam);
      if (!apex) continue;
      const lo = baseCS.map((q) => dsToScreen(q, 0, cam));
      const hp = hull(lo.concat([{ x: apex.u, y: apex.v }]));
      if (hp.length < 3) continue;
      pushFace({ id: o.id, kind: "volume", pts: hp, fill: "#f1f1f1", stroke: "#4a4a4a", d: near, order: 1 });
      continue;
    }

    if (type === "tree") {
      // ствол + цилиндр кроны на стволе
      const trunkTop = Math.min(h * 0.4, 2.2);
      const tw = Math.max(0.08, Math.min(0.2, r * 0.12));
      const trunkCS = clipDS(ring(centerW.x, centerW.y, tw, 12).map((p) => toDS(p, cam)), NEAR, 1e6);
      if (trunkCS.length >= 3) {
        const lo = trunkCS.map((q) => dsToScreen(q, 0, cam));
        const hi = trunkCS.map((q) => dsToScreen(q, trunkTop, cam));
        pushFace({
          id: o.id,
          kind: "volume",
          pts: hull(lo.concat(hi)),
          fill: "#f1f1f1",
          stroke: "#4a4a4a",
          d: near,
          order: 1,
        });
      }
      const crown = hullOf(trunkTop, h);
      if (crown) {
        pushFace({
          id: o.id,
          kind: "volume",
          pts: crown.pts,
          fill: "#f1f1f1",
          stroke: "#4a4a4a",
          lines: crown.lines,
          d: near,
          order: 1,
        });
      }
      continue;
    }

    const f = hullOf(0, h);
    if (f) {
      pushFace({
        id: o.id,
        kind: "volume",
        pts: f.pts,
        fill: "#f1f1f1",
        stroke: "#4a4a4a",
        lines: f.lines,
        d: near,
        order: 1,
      });
    }
  }

  // дальние → ближние; плоскости на земле — раньше объёмов
  faces.sort((a, b) => (a.order - b.order) || (b.d - a.d));

  let big: S6Big | null = null;
  for (const [id, c] of cover) {
    if (c.share > 0.34 && (!big || c.share > big.share)) big = { id, label: c.label, share: c.share };
  }

  return { faces, big, horizon: cam.v0, width, height };
}

export function hitFace(scene: S6Scene, x: number, y: number): string | null {
  for (let i = scene.faces.length - 1; i >= 0; i--) {
    const f = scene.faces[i]!;
    if (pointInPoly({ x, y }, f.pts)) return f.id;
  }
  return null;
}

function pointInPoly(pt: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x)
      inside = !inside;
  }
  return inside;
}
