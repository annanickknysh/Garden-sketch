import type { PlanObject, Project, ViewConfig, ViewPoint } from "./db";
import { typeInfo } from "./types";

export const DEPTH_MIN = 5;
export const DEPTH_MAX = 60;
export const DEPTH_DEFAULT = 20;
export const OFFSET_DEFAULT = 1.6;
/** угол сектора обзора на плане, градусы (совпадает с углом обзора по умолчанию) */
export const VIEW_FOV = 60;

export const COMPASS_OPTIONS: { id: NonNullable<ViewConfig["compass"]>; label: string }[] = [
  { id: "S>N", label: "С юга на север" },
  { id: "N>S", label: "С севера на юг" },
  { id: "W>E", label: "С запада на восток" },
  { id: "E>W", label: "С востока на запад" },
];

export function objLabel(o: PlanObject, index: number): string {
  const t = typeInfo(o.type);
  return `№ ${index + 1} · ${o.name ?? t.label}`;
}

export function dist(a: ViewPoint, b: ViewPoint): number {
  return Math.hypot(b.x - a.x, b.y - a.y);
}

/** радиус объекта вдоль направления dir (единичный вектор), метры */
export function radiusAlong(o: PlanObject, dir: ViewPoint): number {
  if (o.polygonM && o.polygonM.length > 2) {
    let r = 0;
    for (const q of o.polygonM) {
      const p = (q.x - o.cxM) * dir.x + (q.y - o.cyM) * dir.y;
      if (p > r) r = p;
    }
    return Math.max(r, 0.1);
  }
  return Math.max(o.diameterM / 2, 0.1);
}

/** точка у края объекта со стороны цели плюс отступ, метры */
export function edgePoint(o: PlanObject, target: ViewPoint, offsetM: number): ViewPoint {
  let dx = target.x - o.cxM;
  let dy = target.y - o.cyM;
  let len = Math.hypot(dx, dy);
  if (len < 1e-6) {
    dx = 0;
    dy = -1;
    len = 1;
  }
  const dir = { x: dx / len, y: dy / len };
  const r = radiusAlong(o, dir) + Math.max(0, offsetM);
  return { x: o.cxM + dir.x * r, y: o.cyM + dir.y * r };
}

export function insideObject(o: PlanObject, pt: ViewPoint): boolean {
  if (o.kind === "plant") {
    return Math.hypot(pt.x - o.cxM, pt.y - o.cyM) < o.diameterM / 2;
  }
  if (o.polygonM && o.polygonM.length > 2) {
    let inside = false;
    for (let i = 0, j = o.polygonM.length - 1; i < o.polygonM.length; j = i++) {
      const a = o.polygonM[i]!;
      const b = o.polygonM[j]!;
      if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x)
        inside = !inside;
    }
    return inside;
  }
  return false;
}

export function findInside(objects: PlanObject[], pt: ViewPoint): PlanObject | null {
  return objects.find((o) => insideObject(o, pt)) ?? null;
}

/** границы плана по объектам, метры */
export function planBounds(objects: PlanObject[]): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  for (const o of objects) {
    if (o.polygonM && o.polygonM.length) {
      for (const q of o.polygonM) {
        x0 = Math.min(x0, q.x);
        y0 = Math.min(y0, q.y);
        x1 = Math.max(x1, q.x);
        y1 = Math.max(y1, q.y);
      }
    } else {
      const r = o.diameterM / 2;
      x0 = Math.min(x0, o.cxM - r);
      y0 = Math.min(y0, o.cyM - r);
      x1 = Math.max(x1, o.cxM + r);
      y1 = Math.max(y1, o.cyM + r);
    }
  }
  if (!Number.isFinite(x0)) return { x0: 0, y0: 0, x1: 10, y1: 10 };
  return { x0, y0, x1, y1 };
}

export function compassPoints(
  objects: PlanObject[],
  dir: NonNullable<ViewConfig["compass"]>,
): { from: ViewPoint; to: ViewPoint } {
  const b = planBounds(objects);
  const cx = (b.x0 + b.x1) / 2;
  const cy = (b.y0 + b.y1) / 2;
  // y в координатах плана растёт вниз, значит юг — это +y
  const v = {
    "S>N": { x: 0, y: -1 },
    "N>S": { x: 0, y: 1 },
    "W>E": { x: 1, y: 0 },
    "E>W": { x: -1, y: 0 },
  }[dir];
  const half = Math.max(b.x1 - b.x0, b.y1 - b.y0) / 2;
  const from = { x: cx - v.x * half, y: cy - v.y * half };
  const to = { x: cx + v.x * half, y: cy + v.y * half };
  return { from, to };
}

/** точки «от» и «к» с учётом привязки к объектам */
export function resolveView(
  view: ViewConfig,
  objects: PlanObject[],
): { from: ViewPoint; to: ViewPoint } {
  let to = view.to;
  const toObj = view.toObjId ? objects.find((o) => o.id === view.toObjId) : null;
  if (toObj) to = { x: toObj.cxM, y: toObj.cyM };
  let from = view.from;
  const fromObj = view.fromObjId ? objects.find((o) => o.id === view.fromObjId) : null;
  if (fromObj) from = edgePoint(fromObj, to, view.offsetM ?? OFFSET_DEFAULT);
  if (view.mode === "compass" && view.compass) {
    const c = compassPoints(objects, view.compass);
    return c;
  }
  return { from, to };
}

/** вид по умолчанию: от постройки (или крупного дерева) к чану (или дальнему объекту) */
export function defaultView(objects: PlanObject[]): ViewConfig {
  const byArea = (a: PlanObject, b: PlanObject): number =>
    (b.areaM2 ?? Math.PI * (b.diameterM / 2) ** 2) - (a.areaM2 ?? Math.PI * (a.diameterM / 2) ** 2);
  const building = objects.filter((o) => o.kind === "building").sort(byArea)[0];
  const tub = objects.find((o) => o.type === "tub");
  const fromObj =
    building ??
    objects
      .filter((o) => o.kind === "plant" && (o.type === "tree" || o.type === "conifer"))
      .sort(byArea)[0] ??
    objects[0];
  if (!fromObj) {
    return {
      from: { x: 0, y: 10 },
      to: { x: 0, y: 0 },
      depthM: DEPTH_DEFAULT,
      age: "adult",
      mode: "objects",
      offsetM: OFFSET_DEFAULT,
    };
  }
  let toObj: PlanObject | undefined = tub && tub.id !== fromObj.id ? tub : undefined;
  if (!toObj) {
    let best = -1;
    for (const o of objects) {
      if (o.id === fromObj.id) continue;
      const d = dist(objPoint(fromObj), objPoint(o));
      if (d > best) {
        best = d;
        toObj = o;
      }
    }
  }
  const to = toObj ? objPoint(toObj) : { x: fromObj.cxM, y: fromObj.cyM - 5 };
  const from = edgePoint(fromObj, to, OFFSET_DEFAULT);
  return {
    from,
    to,
    depthM: DEPTH_DEFAULT,
    age: "adult",
    mode: "objects",
    fromObjId: fromObj.id,
    toObjId: toObj?.id,
    offsetM: OFFSET_DEFAULT,
  };
}

function objPoint(o: PlanObject): ViewPoint {
  return { x: o.cxM, y: o.cyM };
}

export function allObjectsCount(project: Project): number {
  return project.objects?.length ?? 0;
}
