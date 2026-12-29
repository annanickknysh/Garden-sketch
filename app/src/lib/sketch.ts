/**
 * Шаг 7 «Скетч»: рисунки библиотеки встают в объёмы, примитивы без рисунка
 * обводятся той же линией. Тот же строитель даёт SVG нужного размера —
 * для экрана (800×600) и для PNG 3200×2400 (Т-7.4).
 */
import { makeCamera, toCameraSpace, type Camera } from "@garden-sketch/core";
import type { PlanObject, Project, ViewConfig } from "./db";
import { defaultTypeFor } from "./types";
import { resolveView, dist } from "./view";
import { buildScene, objHeight } from "./volumes";

export const SKETCH_W = 800;
export const SKETCH_H = 600;
export const EXPORT_W = 3200;
export const EXPORT_H = 2400;

export interface LibDrawing {
  id: string;
  label: string;
  /** тип объекта, к которому относится рисунок (Б-3) */
  type?: string;
  /** высота по умолчанию, м (Б-3) */
  heightM?: number;
  /** точка опоры: «base» — центр основания */
  anchor?: string;
  opaque: boolean;
  tile?: boolean;
  base: [number, number];
  fill?: string | null;
  strokes: string[];
  /** PNG-силуэт из макетов (имя файла в library/) */
  image?: string;
  /** тот же PNG как data:URL — нужен для экспорта SVG→PNG без внешних запросов */
  imageData?: string;
}

export interface Library {
  byType: Record<string, string>;
  drawings: Record<string, LibDrawing>;
  /** файлы, которые не удалось прочитать (С-11) */
  errors?: string[];
}

/**
 * Рисунки, которые были у типов до появления выбора (Б-5): старый объект без
 * drawingId получает ровно тот рисунок, что и раньше, даже если библиотека
 * пополнилась. Новый рисунок подхватывается только осознанным выбором.
 */
export const LEGACY_DRAWING: Record<string, string> = {
  bush: "bush",
  tree: "tree",
  conifer: "conifer",
  perennial: "perennial-flower",
  grass: "grass",
  tub: "tub",
  pond: "water",
  path: "path",
};

export function defaultDrawingId(type: string | undefined): string | undefined {
  return type ? LEGACY_DRAWING[type] : undefined;
}

export async function loadLibrary(): Promise<Library> {
  const base = `${import.meta.env.BASE_URL}library/`;
  const res = await fetch(`${base}index.json`);
  if (!res.ok) throw new Error("Нет списка рисунков");
  const idx = (await res.json()) as {
    drawings?: Record<string, string> | string[];
    byType?: Record<string, string>;
  };
  const ids = Array.isArray(idx.drawings) ? idx.drawings : Object.keys(idx.drawings ?? {});
  const drawings: Record<string, LibDrawing> = {};
  const errors: string[] = [];
  await Promise.all(
    ids.map(async (id) => {
      try {
        const r = await fetch(`${base}${id}.json`);
        if (!r.ok) throw new Error(String(r.status));
        const d = (await r.json()) as LibDrawing;
        if (!d || typeof d.id !== "string" || !Array.isArray(d.strokes)) throw new Error("bad");
        if (d.image) {
          try {
            const ir = await fetch(`${base}${d.image}`);
            if (ir.ok) {
              const blob = await ir.blob();
              d.imageData = await new Promise<string>((resolve, reject) => {
                const fr = new FileReader();
                fr.onload = () => resolve(String(fr.result));
                fr.onerror = () => reject(fr.error);
                fr.readAsDataURL(blob);
              });
            }
          } catch {
            /* останется векторный рисунок, если PNG не загрузился */
          }
        }
        drawings[id] = d;
      } catch {
        errors.push(id); // один битый файл не ломает остальные (С-11)
      }
    }),
  );
  return { byType: idx.byType ?? {}, drawings, errors };
}

type Pt = { x: number; y: number };
type DS = { d: number; s: number };

const NEAR = 0.15;
const INK = "#1f1f1f";

function ring(cx: number, cy: number, r: number, n = 32): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r });
  }
  return out;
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

const ptsStr = (pts: Pt[]) => pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");

/** отпечаток плана: меняется — старые скетчи помечаются «план изменился» (Т-7.6) */
export function planSignature(project: Project): string {
  const objs = (project.objects ?? []).map((o) => [
    o.id,
    o.type,
    o.name,
    o.kind,
    Math.round(o.cxM * 100),
    Math.round(o.cyM * 100),
    Math.round(o.diameterM * 100),
    o.heightM != null ? Math.round(o.heightM * 100) : null,
    o.heightNowM != null ? Math.round(o.heightNowM * 100) : null,
    (o.polygonM ?? []).map((q) => `${Math.round(q.x * 100)},${Math.round(q.y * 100)}`).join(" "),
    o.drawingId ?? null,
  ]);
  const s = JSON.stringify([project.cellMeters, project.northDeg ?? 0, objs]);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16);
}

/** толщина пера: передний план чуть толще, дальний тоньше */
function penWidth(d: number, k: number): number {
  const w = d < 6 ? 2.0 : d < 14 ? 1.65 : 1.35;
  return +(w * k).toFixed(2);
}

export interface SketchOpts {
  eyeHeight: number;
  fov: number;
  width: number;
  height: number;
  mode: "sketch" | "volumes";
  lib?: Library | null;
}

const GROUND_TYPES = new Set(["path", "grass", "pond"]);

export function buildSketchSvg(objects: PlanObject[], view: ViewConfig, opts: SketchOpts): string {
  const W = opts.width;
  const H = opts.height;
  const k = W / SKETCH_W;
  const lib = opts.lib;
  const hidden = new Set(view.hidden ?? []);
  const pts = resolveView(view, objects);
  const cam = makeCamera({
    from: { x: pts.from.x, y: -pts.from.y },
    to: { x: pts.to.x, y: -pts.to.y },
    eyeHeight: opts.eyeHeight,
    fovDeg: opts.fov,
    width: W,
    height: H,
    depth: view.depthM,
  });
  const eye = { x: pts.from.x, y: pts.from.y };

  type Item = { d: number; order: number; svg: string; defs?: string };
  const items: Item[] = [];
  let clipN = 0;

  for (const o of objects) {
    if (hidden.has(o.id)) continue;
    const type = o.type ?? defaultTypeFor(o);
    const isGround = GROUND_TYPES.has(type);
    const isPoly = !!(o.polygonM && o.polygonM.length > 2);
    const polyW: Pt[] = isPoly ? o.polygonM!.map((q) => ({ x: q.x, y: -q.y })) : [];
    const centerW = { x: o.cxM, y: -o.cyM };
    const r = o.diameterM / 2;
    const near = isPoly
      ? Math.min(...polyW.map((p) => dist(eye, { x: p.x, y: -p.y })))
      : dist(eye, { x: o.cxM, y: o.cyM }) - r;
    if (!(near < view.depthM)) continue;

    const h = Math.max(0.05, objHeight(o, view.age));

    if (isGround) {
      const ring0 = isPoly ? polyW : ring(centerW.x, centerW.y, Math.max(r, 0.2), 28);
      const cs = clipDS(ring0.map((p) => toDS(p, cam)), NEAR, cam.depth);
      if (cs.length < 3) continue;
      const gp = cs.map((q) => dsToScreen(q, 0, cam));
      const id = `clip${clipN++}`;
      const tileId = o.drawingId ?? (type === "pond" ? "water" : type === "path" ? "path" : "grass");
      const drawing = lib?.drawings[tileId] ?? lib?.drawings[type === "pond" ? "water" : type === "path" ? "path" : "grass"];
      const lw = penWidth(near, k) * 0.8;
      let inner = "";
      if (drawing) {
        // только в пределах кадра: точка у самого глаза даёт огромные координаты
        const b = gp.reduce(
          (a, q) => ({
            x0: Math.min(a.x0, q.x),
            y0: Math.min(a.y0, q.y),
            x1: Math.max(a.x1, q.x),
            y1: Math.max(a.y1, q.y),
          }),
          { x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity },
        );
        b.x0 = Math.max(b.x0, 0);
        b.y0 = Math.max(b.y0, 0);
        b.x1 = Math.min(b.x1, W);
        b.y1 = Math.min(b.y1, H);
        if (!(b.x1 > b.x0 && b.y1 > b.y0)) continue;
        const step = Math.max(k * 64, Math.min(k * 150, (b.x1 - b.x0 + b.y1 - b.y0) * 0.14 + k * 50));
        for (let gy = b.y0 - step; gy < b.y1 + step; gy += step) {
          for (let gx = b.x0 - step; gx < b.x1 + step; gx += step) {
            if ((Math.round(gx / step) + Math.round(gy / step)) % 2) continue;
            inner += `<g transform="translate(${gx.toFixed(1)} ${gy.toFixed(1)}) scale(${(step / 100).toFixed(3)})">${drawing.strokes
              .map(
                (d) =>
                  `<path d="${d}" fill="none" stroke="${INK}" stroke-width="${(lw * 100 / step).toFixed(2)}" stroke-linecap="round" vector-effect="non-scaling-stroke"/>`,
              )
              .join("")}</g>`;
          }
        }
      }
      const edge =
        type === "pond"
          ? `<polygon points="${ptsStr(gp)}" fill="none" stroke="${INK}" stroke-width="${(lw * 1.25).toFixed(2)}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
          : type === "path"
            ? `<polygon points="${ptsStr(gp)}" fill="none" stroke="${INK}" stroke-width="${(lw * 0.9).toFixed(2)}" stroke-linejoin="round" vector-effect="non-scaling-stroke" opacity="0.75"/>`
            : "";
      items.push({
        d: near,
        order: 0,
        defs: `<clipPath id="${id}"><polygon points="${ptsStr(gp)}"/></clipPath>`,
        svg: `<g clip-path="url(#${id})">${inner}</g>${edge}`,
      });
      continue;
    }

    // объём
    const ringW = isPoly ? polyW : ring(centerW.x, centerW.y, r, 32);
    const baseCS = clipDS(ringW.map((p) => toDS(p, cam)), NEAR, 1e6);
    const hullPts: Pt[] = [];
    if (baseCS.length >= 3) {
      hullPts.push(...baseCS.map((q) => dsToScreen(q, 0, cam)));
      hullPts.push(...baseCS.map((q) => dsToScreen(q, h, cam)));
    }
    const hp = hull(hullPts);
    const lw = penWidth(near, k);
    const topLine =
      isPoly && baseCS.length >= 3
        ? `<polygon points="${ptsStr(baseCS.map((q) => dsToScreen(q, h, cam)))}" fill="none" stroke="${INK}" stroke-width="${(lw * 0.8).toFixed(2)}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>`
        : "";

    const frozenId = o.drawingId ?? defaultDrawingId(type);
    const drawingId = frozenId && lib?.drawings[frozenId] ? frozenId : lib?.byType[type];
    const drawing = drawingId ? lib?.drawings[drawingId] : undefined;
    const centerDS = toDS(centerW, cam);
    let body = "";
    let hasDrawing = false;

    if (drawing && centerDS.d > NEAR && hp.length >= 3) {
      const ub = dsToScreen(centerDS, 0, cam);
      // С-7: рисунок вписывается в силуэт объёма — основание по низу силуэта,
      // ширина по его ширине, верх по верхней точке силуэта (допуск 2 px на 3200)
      const box = hp.reduce(
        (a, q) => ({
          x0: Math.min(a.x0, q.x),
          x1: Math.max(a.x1, q.x),
          y0: Math.min(a.y0, q.y),
          y1: Math.max(a.y1, q.y),
        }),
        { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity },
      );
      const widthPx = Math.max(1, box.x1 - box.x0);
      const heightPx = Math.max(1, box.y1 - box.y0);
      hasDrawing = true;
      const sx = widthPx / 100;
      const sy = heightPx / 100;
      const tr = `translate(${ub.x.toFixed(1)} ${box.y1.toFixed(1)}) scale(${sx.toFixed(4)} ${sy.toFixed(4)}) translate(-50 -100)`;
      // PNG-силуэт из макетов: детальный рисунок вместо векторных штрихов.
      // В library PNG уже приведён к квадрату 512×512 с опорой внизу по центру.
      const img = drawing.imageData
        ? `<image href="${drawing.imageData}" x="0" y="0" width="100" height="100" preserveAspectRatio="none"/>`
        : "";
      const lines = img
        ? img
        : drawing.strokes
            .map((d) => {
              const common = `d="${d}" fill="none" stroke-linejoin="round" stroke-linecap="round" vector-effect="non-scaling-stroke"`;
              const under = drawing.opaque
                ? ""
                : `<path ${common} stroke="#ffffff" stroke-width="${(lw + 3.2 * k).toFixed(2)}"/>`;
              return `${under}<path ${common} stroke="${INK}" stroke-width="${lw.toFixed(2)}"/>`;
            })
            .join("");
      const fill = drawing.opaque && !img
        ? `${drawing.fill ? `<path d="${drawing.fill}" fill="#ffffff" stroke="none"/>` : ""}`
        : "";
      // ствол дерева закрывает то, что сзади (у кроны подложка — её заливка)
      let trunkBack = "";
      if (drawing.opaque && type === "tree") {
        const trunkTop = Math.min(h * 0.4, 2.2);
        const tw = Math.max(0.08, Math.min(0.2, r * 0.12));
        const tcs = clipDS(ring(centerW.x, centerW.y, tw, 12).map((p) => toDS(p, cam)), NEAR, 1e6);
        if (tcs.length >= 3) {
          const tpts = hull([
            ...tcs.map((q) => dsToScreen(q, 0, cam)),
            ...tcs.map((q) => dsToScreen(q, trunkTop + 0.05, cam)),
          ]);
          trunkBack = `<polygon points="${ptsStr(tpts)}" fill="#ffffff" stroke="none"/>`;
        }
      }
      body = `${trunkBack}<g transform="${tr}">${fill}${lines}</g>${topLine}`;
    } else {
      // нет рисунка — примитив той же линией (Т-7.2)
      body =
        hp.length >= 3
          ? `<polygon points="${ptsStr(hp)}" fill="#ffffff" stroke="${INK}" stroke-width="${lw.toFixed(2)}" stroke-linejoin="round" vector-effect="non-scaling-stroke"/>${topLine}`
          : "";
    }
    if (!body) continue;
    items.push({ d: near, order: 1, svg: body });
  }

  items.sort((a, b) => a.order - b.order || b.d - a.d);
  const defs = items
    .filter((it) => it.defs)
    .map((it) => it.defs)
    .join("");
  const body = items.map((it) => it.svg).join("\n");

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><defs>${defs}</defs><rect width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>`;
}

/** переключатель «Скетч ⇄ Объёмы» (Т-7.3): объёмы — как на шаге 6 */
export function buildVolumesSvg(objects: PlanObject[], view: ViewConfig, opts: SketchOpts): string {
  const W = opts.width;
  const H = opts.height;
  const k = W / SKETCH_W;
  const sc = buildScene(objects, view, { eyeHeight: opts.eyeHeight, fov: opts.fov, width: W, height: H });
  let body = `<line x1="0" y1="${sc.horizon.toFixed(1)}" x2="${W}" y2="${sc.horizon.toFixed(1)}" stroke="#d9d4c7" stroke-width="${(1 * k).toFixed(2)}" stroke-dasharray="${(6 * k).toFixed(1)} ${(6 * k).toFixed(1)}"/>`;
  for (const f of sc.faces) {
    if (f.pick) continue;
    if (f.stroke === "none") {
      body += `<polygon points="${ptsStr(f.pts)}" fill="${f.fill}" stroke="${f.fill}" stroke-width="${(0.6 * k).toFixed(2)}" stroke-linejoin="round"/>`;
    } else {
      body += `<polygon points="${ptsStr(f.pts)}" fill="${f.fill}" stroke="${f.stroke}" stroke-width="${(1.05 * k).toFixed(2)}" stroke-linejoin="round"/>`;
    }
    if (f.lines) {
      for (const ln of f.lines) {
        body += `<polyline points="${ptsStr(ln)}" fill="none" stroke="${f.stroke}" stroke-width="${(0.75 * k).toFixed(2)}" stroke-linejoin="round" opacity="0.55"/>`;
      }
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#ffffff"/>${body}</svg>`;
}

export function buildPictureSvg(objects: PlanObject[], view: ViewConfig, opts: SketchOpts): string {
  return opts.mode === "volumes" ? buildVolumesSvg(objects, view, opts) : buildSketchSvg(objects, view, opts);
}
