<script lang="ts">
  import {
    detectBlackRings,
    detectBuildings,
    detectGrid,
    detectOpenRings,
    detectPaths,
    detectRings,
    detectWater,
    groupConcentric,
    ribbon,
  } from "@garden-sketch/core";
  import type { ShapeRegion } from "@garden-sketch/core";
  import { tick } from "svelte";
  import { dismissStorageFull, go, saveCurrent, storage, store } from "../lib/state.svelte";
  import type {
    GridInfo,
    ImportSummary,
    ObjectType,
    PlanObject,
    PlanSnapshot,
    Raster,
    RasterAlign,
    ViewConfig,
    ViewPoint,
  } from "../lib/db";
  import { allNames, deleteSketch, getSketch, putSketch, putName } from "../lib/db";
  import type { SketchRecord } from "../lib/db";
  import { OBJECT_TYPES, defaultTypeFor, ratioHeightNow, sizePx, typeInfo } from "../lib/types";
  import { toast } from "../lib/toast.svelte";
  import { downloadBlob, exportPlanZip, markBackup, safeFileName } from "../lib/transfer";
  import { stepHelp } from "../lib/help";
  import ProcreateHelp from "../lib/ProcreateHelp.svelte";
  import { detectRaster } from "../lib/detect";
  import CropDialog from "../lib/CropDialog.svelte";
  import {
    COMPASS_OPTIONS,
    DEPTH_DEFAULT,
    DEPTH_MAX,
    DEPTH_MIN,
    OFFSET_DEFAULT,
    VIEW_FOV,
    dist,
    edgePoint,
    findInside,
    objLabel,
    planBounds,
    resolveView,
  } from "../lib/view";
  import {
    EXPORT_H,
    EXPORT_W,
    buildPictureSvg,
    defaultDrawingId,
    loadLibrary,
    planSignature,
    type Library,
  } from "../lib/sketch";
  import {
    EYE_DEFAULT,
    EYE_MAX,
    EYE_MIN,
    FOV_DEFAULT,
    FOV_MAX,
    FOV_MIN,
    IMG_H,
    IMG_W,
    buildScene,
    hitFace,
    objHeight,
  } from "../lib/volumes";

  let { id, step }: { id: string; step: number } = $props();

  const titles: Record<number, string> = {
    1: "Снимки плана",
    2: "Масштаб и север",
    3: "Что распознано",
    4: "Типы и высоты",
    5: "Откуда смотрим",
    6: "Объёмы",
    7: "Скетч",
  };

  const project = $derived(store.current);
  let busy = $state(false);
  let gridBusy = $state(false);
  let gridError = $state("");
  let gridDone = $state(false);
  let ringsBusy = $state(false);
  let ringsError = $state("");
  let ringsDone = $state(false);
  let history = $state<PlanObject[][]>([]);
  let reviewIdx = $state(0);
  let sel4 = $state<string[]>([]);
  let pend4 = $state<{
    type: ObjectType;
    heightM: number;
    heightNowM?: number;
    drawingId?: string;
    heightConfirmed: boolean;
    heightNowConfirmed?: boolean;
  } | null>(null);
  let typesDone = $state(false);
  let namesLoaded = false;
  let nameList = $state<{ name: string; type: ObjectType; heightM: number; drawingId?: string; updatedAt: string }[]>([]);
  let nameDraft = $state("");
  let reviewing = $state(false);
  let anim = 0;
  let tool = $state<"select" | "box" | "circle" | "contour" | "path">("select");
  let draft = $state<{ x: number; y: number }[]>([]);
  let selectedId = $state<string | null>(null);
  let dragging = $state(false);
  let zoom = $state(1);
  let panX = $state(0);
  let panY = $state(0);
  let wrapW = $state(0);
  let dragMode = $state<"plant" | "shape" | "vertex" | "vfrom" | "vto" | null>(null);
  let dragVertex = $state(-1);
  const activePointers = new Map<number, { x: number; y: number }>();
  let gesture = $state<
    | { kind: "pan"; x0: number; y0: number; panX0: number; panY0: number; moved: boolean }
    | { kind: "pinch"; dist: number; zoom0: number; panX0: number; panY0: number; cx: number; cy: number }
    | null
  >(null);
  let dragInfo: {
    start: { x: number; y: number };
    polygonPx: { x: number; y: number }[];
    linePx?: { x: number; y: number }[];
    cx: number;
    cy: number;
  } | null = null;
  let measuring = $state(false);
  let measurePts = $state<{ x: number; y: number }[]>([]);
  let scaleMode = $state(false);
  let scalePts = $state<{ x: number; y: number }[]>([]);
  let scaleDistM = $state(10);
  let alignBusy = $state(false);
  let alignChecked = $state(false);
  let needAlign = $state(false);
  let alignStage = $state<"none" | "plants" | "other">("none");
  let alignP1 = $state<{ x: number; y: number } | null>(null);
  let alignP2 = $state<{ x: number; y: number } | null>(null);
  let alignDrag = $state<{
    which: "plants" | "other";
    w: number;
    h: number;
    dispW: number;
    dispH: number;
    x: number;
    y: number;
  } | null>(null);
  let newBusy = $state(false);
  let pendingNew = $state<{
    raster: Raster;
    grid: GridInfo;
    fresh: PlanObject[];
    oldRaster: Raster;
    chosenOldId: string | null;
    stage: "old" | "new";
  } | null>(null);
  let cropKind = $state<"plants" | "other" | null>(null);
  let helpOpen = $state(false);
  let helpFocus = $state<number | null>(null);
  let autoHelpShown = $state(false);
  let helpFirstOpen = $state(
    (() => {
      try {
        return localStorage.getItem("garden-sketch:help1-seen") !== "1";
      } catch {
        return true;
      }
    })(),
  );

  async function openHelp(focus: number | null = null) {
    helpFocus = focus;
    helpOpen = true;
    await tick();
    const el =
      (focus != null ? document.querySelector(".help-sheet .phelp li.focus") : null) ??
      document.querySelector(".help-sheet");
    el?.scrollIntoView({ block: focus != null ? "center" : "start" });
  }

  function closeHelp() {
    helpOpen = false;
  }

  function markHelpSeen() {
    helpFirstOpen = false;
    try {
      localStorage.setItem("garden-sketch:help1-seen", "1");
    } catch {
      /* приватный режим */
    }
  }

  function readAsDataUrl(file: File): Promise<string> {
    return new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(file);
    });
  }

  function imageSize(dataUrl: string): Promise<{ width: number; height: number }> {
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => resolve({ width: img.naturalWidth, height: img.naturalHeight });
      img.onerror = () => resolve({ width: 0, height: 0 });
      img.src = dataUrl;
    });
  }

  const cropRaster = $derived(
    cropKind && project ? (project.rasters.find((r) => r.kind === cropKind) ?? null) : null,
  );

  /** Т-1.2: обрезка панелей Procreate; только пока объекты не распознаны */
  async function applyCrop(dataUrl: string, width: number, height: number) {
    if (!project || !cropKind) return;
    if (project.objects && project.objects.length) {
      cropKind = null;
      toast("Обрезать можно до распознавания — загрузите новый рисунок");
      return;
    }
    const kind = cropKind;
    const rasters = project.rasters.map((r) =>
      r.kind === kind ? { kind: r.kind, dataUrl, width, height } : r,
    );
    await saveCurrent({ rasters, grid: null, scale: null, otherGrid: null, align: null });
    gridError = "";
    gridDone = false;
    alignChecked = false;
    needAlign = false;
    alignP1 = null;
    alignP2 = null;
    cropKind = null;
    toast("Снимок обрезан");
  }

  async function pick(e: Event, kind: "plants" | "other") {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !project) return;
    busy = true;
    try {
      const dataUrl = await readAsDataUrl(file);
      const size = await imageSize(dataUrl);
      const rasters = [
        ...project.rasters.filter((r) => r.kind !== kind),
        { kind, dataUrl, ...size },
      ];
      // новый снимок — старую сетку не тащим
      gridError = "";
      gridDone = false;
      ringsError = "";
      ringsDone = false;
      // новый снимок меняет геометрию: прежние объекты (распознанные по одному
      // снимку) больше не соответствуют плану — распознаем заново на шаге 3
      await saveCurrent({ rasters, grid: null, scale: null, otherGrid: null, align: null, objects: null });
      alignChecked = false;
      needAlign = false;
      alignStage = "none";
      alignP1 = null;
      alignP2 = null;
      toast(kind === "plants" ? "Снимок растений добавлен" : "Снимок зданий и дорожек добавлен");
    } catch (err) {
      toast("Не удалось прочитать файл");
      console.error(err);
    } finally {
      busy = false;
      input.value = "";
    }
  }

  const plants = $derived(project?.rasters.find((r) => r.kind === "plants"));
  const other = $derived(project?.rasters.find((r) => r.kind === "other"));
  const grid = $derived(project?.grid ?? null);
  const gridRaster = $derived(
    project?.rasters.find((r) => r.kind === (project?.grid?.kind ?? "plants")) ?? plants,
  );
  const s0 = $derived(
    gridRaster && wrapW ? Math.min(wrapW / gridRaster.width, wrapW / gridRaster.height) : 0,
  );

  async function rasterPixels(dataUrl: string) {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = () => reject(new Error("image"));
      i.src = dataUrl;
    });
    const c = document.createElement("canvas");
    c.width = img.naturalWidth;
    c.height = img.naturalHeight;
    const ctx = c.getContext("2d", { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0);
    const px = ctx.getImageData(0, 0, c.width, c.height);
    return { width: c.width, height: c.height, data: px.data };
  }

  async function ensureGrid() {
    if (!project || project.grid || gridBusy) return;
    const raster = project.rasters.find((r) => r.kind === "plants") ?? project.rasters[0];
    if (!raster) return;
    gridBusy = true;
    gridError = "";
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const i = new Image();
        i.onload = () => resolve(i);
        i.onerror = () => reject(new Error("image"));
        i.src = raster.dataUrl;
      });
      const c = document.createElement("canvas");
      c.width = img.naturalWidth;
      c.height = img.naturalHeight;
      const ctx = c.getContext("2d", { willReadFrequently: true })!;
      ctx.drawImage(img, 0, 0);
      const idata = ctx.getImageData(0, 0, c.width, c.height);
      const g = detectGrid({ width: c.width, height: c.height, data: idata.data });
      if (!g) {
        gridError = "Сетка не найдена. Проверьте, что на снимке видна сетка Procreate.";
        if (!autoHelpShown && !project.scale) {
          autoHelpShown = true;
          openHelp(0);
        }
      } else {
        await saveCurrent({ grid: { kind: raster.kind, ...g } });
        toast("Сетка найдена");
      }
    } catch (err) {
      console.error(err);
      gridError = "Не удалось обработать снимок.";
    } finally {
      gridBusy = false;
      gridDone = true;
    }
  }

  async function collectObjects(): Promise<PlanObject[]> {
    if (!project) return [];
    const mppV = project.grid ? project.cellMeters / project.grid.cellPx : (project.scale?.mpp ?? 0);
    if (!(mppV > 0)) return [];
    const ox = project.grid ? project.grid.offsetX : 0;
    const oy = project.grid ? project.grid.offsetY : 0;
    const mpp = mppV;
    const objects: PlanObject[] = [];
    const raster = project.rasters.find((r) => r.kind === "plants") ?? project.rasters[0];
    let detP: Awaited<ReturnType<typeof detectRaster>> | null = null;
    if (raster) {
      const idata = await rasterPixels(raster.dataUrl);
      detP = await detectRaster(idata, mppV); // Н-2: в воркере
      const found = detP.found;
      const groups = detP.groups;
      for (const grp of groups) {
        objects.push({
          id: crypto.randomUUID(),
          kind: "plant",
          cxPx: grp.x,
          cyPx: grp.y,
          diameterPx: grp.outer.diameterPx,
          innerDiameterPx: grp.inner?.diameterPx,
          cxM: (grp.x - ox) * mpp,
          cyM: (grp.y - oy) * mpp,
          diameterM: grp.outer.diameterPx * mpp,
          innerDiameterM: grp.inner ? grp.inner.diameterPx * mpp : undefined,
          confidence: grp.outer.confidence,
        });
      }
      // незамкнутые кольца: контур с просветом и точкой в центре — предложение
      const open = detP.open.filter(
        (o) =>
          !found.some(
            (c) =>
              Math.hypot(c.x - o.x, c.y - o.y) < c.diameterPx * 0.3 &&
              Math.abs(c.diameterPx - o.diameterPx) / c.diameterPx < 0.35,
          ),
      );
      for (const o of open) {
        objects.push({
          id: crypto.randomUUID(),
          kind: "plant",
          cxPx: o.x,
          cyPx: o.y,
          diameterPx: o.diameterPx,
          cxM: (o.x - ox) * mpp,
          cyM: (o.y - oy) * mpp,
          diameterM: o.diameterPx * mpp,
          confidence: o.confidence,
        });
      }
      // Т-4.2: чёрный круг — чан (тип предлагается, высота подтверждается)
      const blacks = detP.black.filter(
        (b) =>
          !found.some(
            (c) => Math.hypot(c.x - b.x, c.y - b.y) < Math.max(c.diameterPx, b.diameterPx) * 0.5,
          ),
      );
      for (const b of blacks) {
        objects.push({
          id: crypto.randomUUID(),
          kind: "plant",
          type: "tub",
          drawingId: defaultDrawingId("tub"),
          heightM: 1.1,
          heightConfirmed: false,
          cxPx: b.x,
          cyPx: b.y,
          diameterPx: b.diameterPx,
          cxM: (b.x - ox) * mpp,
          cyM: (b.y - oy) * mpp,
          diameterM: b.diameterPx * mpp,
          confidence: b.confidence,
        });
      }
    }

    // Пруды, дорожки и здания: со второго снимка, а если его нет — с того же
    // общего снимка (Т-1.1, Э-2). Второй снимок переводится в координаты
    // снимка растений по общей точке (Т-1.3).
    const other = project.rasters.find((r) => r.kind === "other");
    const source = other ?? raster;
    if (source) {
      const sdata = await rasterPixels(source.dataUrl);
      const al = other && raster && project.align ? project.align : null;
      const k = al?.k ?? 1;
      const mppS = mppV * k;
      const detS = source === raster && detP ? detP : await detectRaster(sdata, mppS);
      const mapPt = (pt: { x: number; y: number }) =>
        al
          ? { x: (pt.x - al.ax2) * al.k + al.ax1, y: (pt.y - al.ay2) * al.k + al.ay1 }
          : pt;
      const ringArea = (poly: { x: number; y: number }[]) => {
        let s = 0;
        for (let i = 0; i < poly.length; i++) {
          const a = poly[i]!;
          const b = poly[(i + 1) % poly.length]!;
          s += a.x * b.y - b.x * a.y;
        }
        return Math.abs(s) / 2;
      };
      const centerOf = (poly: { x: number; y: number }[]) => {
        let x = 0;
        let y = 0;
        for (const pt of poly) {
          x += pt.x;
          y += pt.y;
        }
        return { x: x / poly.length, y: y / poly.length };
      };
      const shapeObj = (s: ShapeRegion, kind: "pond" | "path"): PlanObject => {
        const poly = s.polygon.map(mapPt);
        const c = centerOf(poly);
        return {
          id: crypto.randomUUID(),
          kind,
          cxPx: c.x,
          cyPx: c.y,
          diameterPx: 0,
          cxM: (c.x - ox) * mpp,
          cyM: (c.y - oy) * mpp,
          diameterM: 0,
          polygonPx: poly,
          polygonM: poly.map((pt) => ({ x: (pt.x - ox) * mpp, y: (pt.y - oy) * mpp })),
          widthPx: s.widthPx * k,
          widthM: s.widthPx * k * mpp,
          areaM2: ringArea(poly) * mpp * mpp,
          confidence: s.confidence,
        };
      };
      for (const s of detS.water) objects.push(shapeObj(s, "pond"));
      for (const s of detS.paths) {
        // на снимке растений залитые охристые пятна — не дорожки; их берём только со второго снимка
        if (source === raster && s.filled) continue;
        objects.push(shapeObj(s, "path"));
      }
      for (const s of detS.buildings) {
        const poly = s.polygon.map(mapPt);
        const c = centerOf(poly);
        objects.push({
          id: crypto.randomUUID(),
          kind: "building",
          cxPx: c.x,
          cyPx: c.y,
          diameterPx: 0,
          cxM: (c.x - ox) * mpp,
          cyM: (c.y - oy) * mpp,
          diameterM: 0,
          polygonPx: poly,
          polygonM: poly.map((pt) => ({ x: (pt.x - ox) * mpp, y: (pt.y - oy) * mpp })),
          areaM2: ringArea(poly) * mpp * mpp,
          confidence: s.confidence,
        });
      }
    }
    // чёрный круг внутри здания — это мебель/деталь чертежа, не чан
    const buildings_ = objects.filter((o) => o.kind === "building");
    return objects.filter(
      (o) => o.type !== "tub" || !buildings_.some((b) => findInside([b], { x: o.cxM, y: o.cyM })),
    );
  }

  function countToast(list: PlanObject[]) {
    const nP = list.filter((o) => o.kind === "plant").length;
    const nW = list.filter((o) => o.kind === "pond").length;
    const nR = list.filter((o) => o.kind === "path").length;
    const nB = list.filter((o) => o.kind === "building").length;
    toast(`Растений: ${nP}, прудов: ${nW}, дорожек: ${nR}, зданий: ${nB}`);
  }

  async function ensureRings() {
    if (!project || project.objects || ringsBusy) return;
    if (!(mpp > 0)) return;
    ringsBusy = true;
    ringsError = "";
    try {
      const objects = await collectObjects();
      await saveCurrent({ objects });
      countToast(objects);
    } catch (err) {
      console.error(err);
      ringsError = "Не удалось распознать снимок.";
    } finally {
      ringsBusy = false;
      ringsDone = true;
    }
  }

  /** Та же точка и тот же вид (в пределах 0,3 м и 25% размера). */
  function sameObject(a: PlanObject, b: PlanObject): boolean {
    if (a.kind !== b.kind) return false;
    const lim = mpp > 0 ? 0.3 / mpp : 20;
    if (Math.hypot(a.cxPx - b.cxPx, a.cyPx - b.cyPx) > lim) return false;
    if (a.kind === "plant") {
      return Math.abs(a.diameterPx - b.diameterPx) / Math.max(1, b.diameterPx) <= 0.25;
    }
    return true;
  }

  async function rescan() {
    if (!project || mpp <= 0 || ringsBusy) return;
    ringsBusy = true;
    ringsError = "";
    try {
      remember();
      const fresh = await collectObjects();
      const manual = objects.filter((o) => o.manual);
      const keep = fresh.filter((f) => !manual.some((m) => sameObject(f, m)));
      await saveCurrent({ objects: [...manual, ...keep] });
      toast(`Распознано заново: ${keep.length} · ручных сохранено: ${manual.length}`);
      selectedId = null;
      draft = [];
    } catch (err) {
      console.error(err);
      ringsError = "Не удалось распознать снимок заново.";
    } finally {
      ringsBusy = false;
    }
  }

  async function gridOf(r: { dataUrl: string }) {
    const data = await rasterPixels(r.dataUrl);
    return detectGrid(data);
  }

  /** Автосовмещение по сеткам: k — отношение шагов, сдвиг — разница фаз линий
   *  (берём ближайшую к нулю, чтобы снимки «без смещения» совпали без тапов). */
  function gridAutoAlign(g1: Pick<GridInfo, "cellPx" | "cellX" | "cellY" | "offsetX" | "offsetY">, g2: Pick<GridInfo, "cellPx" | "cellX" | "cellY" | "offsetX" | "offsetY">): RasterAlign | null {
    const k = g1.cellPx / g2.cellPx;
    if (Math.abs(k - 1) > 0.015) return null;
    if (Math.abs(g1.cellX / g2.cellX - k) > 0.02 || Math.abs(g1.cellY / g2.cellY - k) > 0.02) return null;
    const wrap = (v: number, c: number) => {
      let r = ((v % c) + c) % c;
      if (r > c / 2) r -= c;
      return r;
    };
    const ax1 = wrap(g1.offsetX - g2.offsetX * k, g1.cellX);
    const ay1 = wrap(g1.offsetY - g2.offsetY * k, g1.cellY);
    // сдвиг меньше четверти клетки — это несовпадение фаз, а не перенос на клетку
    if (Math.abs(ax1) > g1.cellX * 0.25 || Math.abs(ay1) > g1.cellY * 0.25) return null;
    return { k, ax1, ay1, ax2: 0, ay2: 0 };
  }

  /** Совмещение двух снимков (Т-1.3): по сеткам автоматически, если масштаб
   *  и фаза совпали; иначе просим общую точку. */
  async function initAlign() {
    if (!project || alignBusy || alignChecked) return;
    alignBusy = true;
    try {
      const p = plants;
      const o = other;
      if (!p || !o) return;
      const g1 = project.grid ?? (await gridOf(p));
      const g2 = project.otherGrid ?? (await gridOf(o));
      const patch: Record<string, unknown> = {};
      if (!project.grid && g1) patch.grid = { kind: "plants", ...g1 };
      if (!project.otherGrid && g2) patch.otherGrid = { kind: "other", ...g2 };
      // Автосовмещение по сеткам: одинаковый масштаб (шаг сетки с точностью 1,5%)
      // и фаза линий совпадает — снимки сняты без смещения, точки не нужны.
      const auto = g1 && g2 ? gridAutoAlign(g1, g2) : p.width === o.width && p.height === o.height ? { k: 1, ax1: 0, ay1: 0, ax2: 0, ay2: 0 } : null;
      if (auto) {
        // Совмещение по точкам могло быть задано вручную, но если сетки
        // совпадают, оно лишнее: ставим автоматическое и пересчитываем объекты.
        const cur = project.align;
        const shiftX = (a: RasterAlign) => a.ax1 - a.ax2 * a.k;
        const shiftY = (a: RasterAlign) => a.ay1 - a.ay2 * a.k;
        const same =
          cur &&
          Math.abs(cur.k - auto.k) < 1e-4 &&
          Math.abs(shiftX(cur) - shiftX(auto)) < 0.75 &&
          Math.abs(shiftY(cur) - shiftY(auto)) < 0.75;
        if (!same) {
          patch.align = auto;
          patch.objects = null;
          ringsDone = false;
          ringsError = "";
        }
        needAlign = false;
      } else if (!project.align) {
        needAlign = true;
        alignStage = "plants";
      }
      if (Object.keys(patch).length) await saveCurrent(patch);
    } catch (err) {
      console.error(err);
    } finally {
      alignBusy = false;
      alignChecked = true;
    }
  }

  /** Точка ставится и двигается перетаскиванием; после отпускания не завершаем
   *  совмещение — обе точки можно уточнять, применяем по кнопке «Совместить». */
  function alignPointerDown(e: PointerEvent, which: "plants" | "other") {
    const r = which === "plants" ? plants : other;
    const btn = e.currentTarget as HTMLElement;
    if (!r) return;
    e.preventDefault();
    try {
      btn.setPointerCapture(e.pointerId);
    } catch {
      /* указатель уже отпущен */
    }
    const rect = btn.getBoundingClientRect();
    alignDrag = { which, w: r.width, h: r.height, dispW: rect.width, dispH: rect.height, x: e.clientX, y: e.clientY };
    moveAlignPoint(e, which, rect);
  }

  function moveAlignPoint(e: PointerEvent, which: "plants" | "other", rect: DOMRect) {
    const r = which === "plants" ? plants : other;
    if (!r) return;
    const x = Math.max(0, Math.min(r.width, ((e.clientX - rect.left) / rect.width) * r.width));
    const y = Math.max(0, Math.min(r.height, ((e.clientY - rect.top) / rect.height) * r.height));
    if (which === "plants") alignP1 = { x, y };
    else alignP2 = { x, y };
    alignStage = alignP1 ? "other" : "plants";
    if (alignDrag) alignDrag = { ...alignDrag, x: e.clientX, y: e.clientY };
  }

  function alignPointerMove(e: PointerEvent, which: "plants" | "other") {
    if (!alignDrag || alignDrag.which !== which) return;
    const btn = e.currentTarget as HTMLElement;
    e.preventDefault();
    moveAlignPoint(e, which, btn.getBoundingClientRect());
  }

  function alignPointerUp(e: PointerEvent, which: "plants" | "other") {
    if (!alignDrag || alignDrag.which !== which) return;
    const btn = e.currentTarget as HTMLElement;
    e.preventDefault();
    moveAlignPoint(e, which, btn.getBoundingClientRect());
    alignDrag = null;
  }

  function alignLoupeStyle() {
    if (!alignDrag) return "";
    const r = alignDrag.which === "plants" ? plants : other;
    if (!r) return "";
    const px = (alignDrag.which === "plants" ? alignP1 : alignP2) ?? { x: 0, y: 0 };
    const bx = (px.x / alignDrag.w) * alignDrag.dispW;
    const by = (px.y / alignDrag.h) * alignDrag.dispH;
    const z = 4;
    return `background-image:url(${r.dataUrl});background-size:${alignDrag.dispW * z}px ${alignDrag.dispH * z}px;background-position:${-(bx * z - 64)}px ${-(by * z - 64)}px;`;
  }

  async function finishAlign() {
    if (!project || !alignP1 || !alignP2) return;
    const g1 = project.grid;
    const g2 = project.otherGrid;
    const k = g1 && g2 ? g1.cellPx / g2.cellPx : 1;
    await saveCurrent({
      align: { k, ax1: alignP1.x, ay1: alignP1.y, ax2: alignP2.x, ay2: alignP2.y },
      // геометрия дорожек/зданий меняется — старые объекты больше не годятся
      objects: project.objects?.length ? null : project.objects,
    });
    ringsDone = false;
    ringsError = "";
    needAlign = false;
    alignStage = "none";
    alignChecked = true;
    toast(
      Math.abs(k - 1) < 0.01
        ? "Снимки совмещены по общей точке"
        : `Снимки совмещены, масштаб ${k.toFixed(2)}×`,
    );
  }

  async function redoAlign() {
    if (!project) return;
    alignP1 = null;
    alignP2 = null;
    alignStage = "plants";
    needAlign = true;
    await saveCurrent({ align: null });
  }

  /** Снимки не совмещены, а размеры/масштаб разные — предупреждение на шаге 3. */
  const misaligned = $derived.by(() => {
    if (!project || !plants || !other) return false;
    if (project.align) return false;
    if (plants.width !== other.width || plants.height !== other.height) return true;
    const g1 = project.grid;
    const g2 = project.otherGrid;
    return Boolean(g1 && g2 && Math.abs(g1.cellPx - g2.cellPx) / g1.cellPx > 0.01);
  });

  // ——— Новый рисунок того же участка (Т-9.1…9.8) ———

  const hasObjects = $derived((project?.objects?.length ?? 0) > 0);

  function sizeClose(a: PlanObject, b: PlanObject): boolean {
    if (a.kind !== b.kind) return false;
    // размер кольца — только у растений (Т-9.6); формы сверяем по месту
    if (a.kind !== "plant") return true;
    const d = Math.max(0.05, b.diameterM);
    return Math.abs(a.diameterM - b.diameterM) / d <= 0.25;
  }

  /** Сдвиг нового рисунка к старому плану по совпадению растений. */
  function findShift(oldObjs: PlanObject[], fresh: PlanObject[]) {
    const op = oldObjs.filter((o) => o.kind === "plant");
    const np = fresh.filter((o) => o.kind === "plant");
    if (!op.length || !np.length) return null;
    const votes = new Map<string, { dx: number; dy: number; n: number }>();
    for (const n of np) {
      for (const o of op) {
        const dx = o.cxM - n.cxM;
        const dy = o.cyM - n.cyM;
        const key = `${Math.round(dx * 10)},${Math.round(dy * 10)}`;
        const v = votes.get(key) ?? { dx: 0, dy: 0, n: 0 };
        v.dx += dx;
        v.dy += dy;
        v.n += 1;
        votes.set(key, v);
      }
    }
    const top = [...votes.values()].sort((a, b) => b.n - a.n).slice(0, 25);
    const scoreAt = (dx: number, dy: number) => {
      let score = 0;
      let close = 0;
      for (const n of np) {
        let best: PlanObject | null = null;
        let bd = 0.3;
        for (const o of op) {
          const d = Math.hypot(o.cxM - (n.cxM + dx), o.cyM - (n.cyM + dy));
          if (d <= bd) {
            bd = d;
            best = o;
          }
        }
        if (best) {
          score++;
          if (sizeClose(best, n)) close++;
        }
      }
      return { score, close };
    };
    const scored = top
      .map((v) => {
        const dx = v.dx / v.n;
        const dy = v.dy / v.n;
        return { dx, dy, ...scoreAt(dx, dy) };
      })
      .sort((a, b) => b.score - a.score || b.close - a.close);
    if (!scored.length) return null;
    const best = scored[0]!;
    const second = scored.find((c) => Math.hypot(c.dx - best.dx, c.dy - best.dy) > 0.6);
    const ambiguous = best.score < 3 || Boolean(second && second.score >= best.score);
    return { ...best, ambiguous };
  }

  function pxOfM(m: number, mppV: number, off: number): number {
    return m / mppV + off;
  }

  /** Старый объект в метрах → пиксели нового снимка. */
  function reproject(o: PlanObject, mppV: number, ox: number, oy: number): PlanObject {
    const r: PlanObject = {
      ...o,
      cxPx: pxOfM(o.cxM, mppV, ox),
      cyPx: pxOfM(o.cyM, mppV, oy),
      diameterPx: o.diameterM / mppV,
      innerDiameterPx: o.innerDiameterM != null ? o.innerDiameterM / mppV : undefined,
      widthPx: o.widthM != null ? o.widthM / mppV : undefined,
    };
    if (o.polygonM) r.polygonPx = o.polygonM.map((pt) => ({ x: pxOfM(pt.x, mppV, ox), y: pxOfM(pt.y, mppV, oy) }));
    if (o.lineM) r.linePx = o.lineM.map((pt) => ({ x: pxOfM(pt.x, mppV, ox), y: pxOfM(pt.y, mppV, oy) }));
    return r;
  }

  /** Обнаруженный на новом снимке объект со сдвигом в систему старого плана. */
  function shiftFresh(o: PlanObject, dx: number, dy: number, mppV: number, ox: number, oy: number): PlanObject {
    const r: PlanObject = { ...o, cxM: o.cxM + dx, cyM: o.cyM + dy };
    r.cxPx = pxOfM(r.cxM, mppV, ox);
    r.cyPx = pxOfM(r.cyM, mppV, oy);
    if (o.polygonM) r.polygonM = o.polygonM.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
    if (r.polygonM) r.polygonPx = r.polygonM.map((pt) => ({ x: pxOfM(pt.x, mppV, ox), y: pxOfM(pt.y, mppV, oy) }));
    if (o.lineM) r.lineM = o.lineM.map((pt) => ({ x: pt.x + dx, y: pt.y + dy }));
    if (r.lineM) r.linePx = r.lineM.map((pt) => ({ x: pxOfM(pt.x, mppV, ox), y: pxOfM(pt.y, mppV, oy) }));
    if (r.polygonM) {
      let s = 0;
      for (let i = 0; i < r.polygonM.length; i++) {
        const a = r.polygonM[i]!;
        const b = r.polygonM[(i + 1) % r.polygonM.length]!;
        s += a.x * b.y - b.x * a.y;
      }
      r.areaM2 = Math.abs(s) / 2;
    }
    return r;
  }

  /** Распознать всё на одном снимке (растения, пруды, дорожки, здания). */
  async function detectAllOnRaster(raster: Raster, grid: GridInfo, cellMeters: number): Promise<PlanObject[]> {
    const mppV = cellMeters / grid.cellPx;
    const ox = grid.offsetX;
    const oy = grid.offsetY;
    const objects: PlanObject[] = [];
    const idata = await rasterPixels(raster.dataUrl);
    const det = await detectRaster(idata, mppV);
    const found = det.found;
    const groups = det.groups;
    for (const grp of groups) {
      objects.push({
        id: crypto.randomUUID(),
        kind: "plant",
        cxPx: grp.x,
        cyPx: grp.y,
        diameterPx: grp.outer.diameterPx,
        innerDiameterPx: grp.inner?.diameterPx,
        cxM: (grp.x - ox) * mppV,
        cyM: (grp.y - oy) * mppV,
        diameterM: grp.outer.diameterPx * mppV,
        innerDiameterM: grp.inner ? grp.inner.diameterPx * mppV : undefined,
        confidence: grp.outer.confidence,
      });
    }
    const open = det.open.filter(
      (o) =>
        !found.some(
          (c) =>
            Math.hypot(c.x - o.x, c.y - o.y) < c.diameterPx * 0.3 &&
            Math.abs(c.diameterPx - o.diameterPx) / c.diameterPx < 0.35,
        ),
    );
    for (const o of open) {
      objects.push({
        id: crypto.randomUUID(),
        kind: "plant",
        cxPx: o.x,
        cyPx: o.y,
        diameterPx: o.diameterPx,
        cxM: (o.x - ox) * mppV,
        cyM: (o.y - oy) * mppV,
        diameterM: o.diameterPx * mppV,
        confidence: o.confidence,
      });
    }
    const shapeObj = (s: ShapeRegion, kind: "pond" | "path"): PlanObject => ({
      id: crypto.randomUUID(),
      kind,
      cxPx: s.centroid.x,
      cyPx: s.centroid.y,
      diameterPx: 0,
      cxM: (s.centroid.x - ox) * mppV,
      cyM: (s.centroid.y - oy) * mppV,
      diameterM: 0,
      polygonPx: s.polygon,
      polygonM: s.polygon.map((pt) => ({ x: (pt.x - ox) * mppV, y: (pt.y - oy) * mppV })),
      widthPx: s.widthPx,
      widthM: s.widthPx * mppV,
      areaM2: s.areaPx * mppV * mppV,
      confidence: s.confidence,
    });
    for (const s of det.water) objects.push(shapeObj(s, "pond"));
    for (const s of det.paths) objects.push(shapeObj(s, "path"));
    for (const b of det.black.filter(
      (b) => !found.some((c) => Math.hypot(c.x - b.x, c.y - b.y) < Math.max(c.diameterPx, b.diameterPx) * 0.5),
    )) {
      // чёрный круг на новом рисунке — тоже чан; внутри здания отбрасывается ниже
      objects.push({
        id: crypto.randomUUID(),
        kind: "plant",
        type: "tub",
        drawingId: defaultDrawingId("tub"),
        heightM: 1.1,
        heightConfirmed: false,
        cxPx: b.x,
        cyPx: b.y,
        diameterPx: b.diameterPx,
        cxM: (b.x - ox) * mppV,
        cyM: (b.y - oy) * mppV,
        diameterM: b.diameterPx * mppV,
        confidence: b.confidence,
      });
    }
    for (const s of det.buildings) {
      objects.push({
        id: crypto.randomUUID(),
        kind: "building",
        cxPx: s.centroid.x,
        cyPx: s.centroid.y,
        diameterPx: 0,
        cxM: (s.centroid.x - ox) * mppV,
        cyM: (s.centroid.y - oy) * mppV,
        diameterM: 0,
        polygonPx: s.polygon,
        polygonM: s.polygon.map((pt) => ({ x: (pt.x - ox) * mppV, y: (pt.y - oy) * mppV })),
        areaM2: s.areaPx * mppV * mppV,
        confidence: s.confidence,
      });
    }
    return objects;
  }

  async function applyNewDrawing(raster: Raster, grid: GridInfo, fresh: PlanObject[], dx: number, dy: number) {
    if (!project) return;
    const cellMeters = project.cellMeters;
    const mppNew = cellMeters / grid.cellPx;
    const ox = grid.offsetX;
    const oy = grid.offsetY;
    const oldObjs = JSON.parse(JSON.stringify(objects)) as PlanObject[];
    const snap: PlanSnapshot = JSON.parse(
      JSON.stringify({
        objects: oldObjs,
        rasters: project.rasters,
        grid: project.grid ?? null,
        otherGrid: project.otherGrid ?? null,
        align: project.align ?? null,
        scale: project.scale ?? null,
        cellMeters,
      }),
    ) as PlanSnapshot;
    const shifted = fresh.map((n) => shiftFresh(n, dx, dy, mppNew, ox, oy));
    const usedOld = new Set<number>();
    const result: PlanObject[] = [];
    const newIds: string[] = [];
    const diffIds: string[] = [];
    let recognized = 0;
    for (const n of shifted) {
      let bi = -1;
      let bd = 0.3;
      oldObjs.forEach((o, i) => {
        if (usedOld.has(i) || o.kind !== n.kind) return;
        const d = Math.hypot(o.cxM - n.cxM, o.cyM - n.cyM);
        if (d <= bd) {
          bd = d;
          bi = i;
        }
      });
      if (bi < 0) {
        newIds.push(n.id);
        result.push(n);
        continue;
      }
      usedOld.add(bi);
      recognized++;
      const old = oldObjs[bi]!;
      const same = sizeClose(old, n);
      if (!same && n.kind === "plant") {
        // сохраняем прежний размер, помечаем «на рисунке другой»
        const keep = reproject(old, mppNew, ox, oy);
        keep.otherSizeM = n.diameterM;
        diffIds.push(keep.id);
        result.push(keep);
      } else if (old.manual) {
        // ручная правка главнее распознанного (Т-9.3)
        result.push(reproject(old, mppNew, ox, oy));
      } else {
        const merged: PlanObject = {
          ...old,
          cxPx: n.cxPx,
          cyPx: n.cyPx,
          diameterPx: n.diameterPx,
          innerDiameterPx: n.innerDiameterPx,
          cxM: n.cxM,
          cyM: n.cyM,
          diameterM: n.diameterM,
          innerDiameterM: n.innerDiameterM,
          polygonPx: n.polygonPx,
          polygonM: n.polygonM,
          widthPx: n.widthPx,
          widthM: n.widthM,
          linePx: n.linePx,
          lineM: n.lineM,
          areaM2: n.areaM2,
        };
        delete merged.otherSizeM;
        result.push(merged);
      }
    }
    // старые, которых нет на новом рисунке
    const x0 = (0 - ox) * mppNew;
    const x1 = (raster.width - ox) * mppNew;
    const y0 = (0 - oy) * mppNew;
    const y1 = (raster.height - oy) * mppNew;
    const missingIds: string[] = [];
    oldObjs.forEach((o, i) => {
      if (usedOld.has(i)) return;
      const localX = o.cxM - dx;
      const localY = o.cyM - dy;
      const inFrame = localX >= x0 && localX <= x1 && localY >= y0 && localY <= y1;
      const keep = reproject(o, mppNew, ox, oy);
      keep.otherSizeM = undefined;
      result.push(keep);
      if (inFrame) missingIds.push(o.id);
    });
    const lastImport: ImportSummary = {
      recognized,
      fresh: newIds.length,
      newIds,
      missingIds,
      diffIds,
      date: new Date().toISOString(),
    };
    await saveCurrent({
      rasters: [raster],
      grid,
      otherGrid: null,
      align: null,
      scale: null,
      objects: result,
      prevPlan: snap,
      lastImport,
    });
    history = [];
    pendingNew = null;
    needAlign = false;
    alignStage = "none";
    alignChecked = true;
    toast(`Новый рисунок: узнано ${recognized}, новых ${newIds.length}`);
    const pid = project.id;
    await saveCurrent({ step: 3 });
    go(`#/plan/${pid}/step/3`);
  }

  async function newDrawingPick(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || !project || newBusy) return;
    input.value = "";
    newBusy = true;
    try {
      const dataUrl = await readAsDataUrl(file);
      const size = await imageSize(dataUrl);
      if (!size.width) throw new Error("image");
      const raster: Raster = { kind: "plants", dataUrl, ...size };
      const px = await rasterPixels(dataUrl);
      const g = detectGrid(px);
      if (!g) {
        toast("На новом рисунке не найдена сетка — без неё не совместить");
        return;
      }
      const gridInfo: GridInfo = { kind: "plants", ...g };
      const full = await detectAllOnRaster(raster, gridInfo, project.cellMeters);
      const oldRaster = project.rasters.find((r) => r.kind === "plants") ?? null;
      const shift = findShift(objects, full);
      if (!shift) {
        await applyNewDrawing(raster, gridInfo, full, 0, 0);
        return;
      }
      if (shift.ambiguous && oldRaster) {
        pendingNew = { raster, grid: gridInfo, fresh: full, oldRaster, chosenOldId: null, stage: "old" };
        toast("Нужно показать один общий объект");
        return;
      }
      await applyNewDrawing(raster, gridInfo, full, shift.dx, shift.dy);
    } catch (err) {
      console.error(err);
      toast("Не удалось загрузить рисунок");
    } finally {
      newBusy = false;
    }
  }

  function pendingOldTap(e: MouseEvent) {
    if (!pendingNew) return;
    const r = pendingNew.oldRaster;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * r.width;
    const y = ((e.clientY - rect.top) / rect.height) * r.height;
    let best: PlanObject | null = null;
    let bd = 90;
    for (const o of objects) {
      if (o.kind !== "plant") continue;
      const d = Math.hypot(o.cxPx - x, o.cyPx - y);
      if (d < bd) {
        bd = d;
        best = o;
      }
    }
    if (!best) {
      toast("Коснись объекта на старом плане");
      return;
    }
    pendingNew = { ...pendingNew, chosenOldId: best.id, stage: "new" };
  }

  function pendingNewTap(e: MouseEvent) {
    if (!pendingNew || !pendingNew.chosenOldId || !project) return;
    const pn = pendingNew;
    const r = pn.raster;
    const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * r.width;
    const y = ((e.clientY - rect.top) / rect.height) * r.height;
    const mppN = project.cellMeters / pn.grid.cellPx;
    const xm = (x - pn.grid.offsetX) * mppN;
    const ym = (y - pn.grid.offsetY) * mppN;
    const old = objects.find((o) => o.id === pn.chosenOldId);
    if (!old) return;
    void applyNewDrawing(pn.raster, pn.grid, pn.fresh, old.cxM - xm, old.cyM - ym);
  }

  async function resolveMissing(id: string, remove: boolean) {
    if (!project?.lastImport) return;
    const li = project.lastImport;
    const lastImport: ImportSummary = { ...li, missingIds: li.missingIds.filter((x) => x !== id) };
    if (remove) {
      remember();
      await saveCurrent({ objects: objects.filter((o) => o.id !== id), lastImport });
    } else {
      await saveCurrent({ lastImport });
    }
  }

  async function acceptOtherSize(o: PlanObject) {
    if (o.otherSizeM == null || !(mpp > 0)) return;
    remember();
    const dPx = o.otherSizeM / mpp;
    await saveCurrent({
      objects: objects.map((x) =>
        x.id === o.id
          ? { ...x, diameterM: o.otherSizeM!, diameterPx: dPx, otherSizeM: undefined, manual: true }
          : x,
      ),
    });
  }

  async function cancelNewDrawing() {
    if (!project?.prevPlan) return;
    const p = project.prevPlan;
    await saveCurrent({
      rasters: p.rasters,
      objects: p.objects,
      grid: p.grid ?? null,
      otherGrid: p.otherGrid ?? null,
      align: p.align ?? null,
      scale: p.scale ?? null,
      cellMeters: p.cellMeters,
      prevPlan: null,
      lastImport: null,
    });
    history = [];
    toast("Загрузка нового рисунка отменена");
  }

  async function closeImportSummary() {
    await saveCurrent({ prevPlan: null, lastImport: null });
  }

  async function exportCopy() {
    if (!project) return;
    try {
      const blob = await exportPlanZip(project);
      downloadBlob(blob, `sketch-${safeFileName(project.name)}.zip`);
      markBackup();
      toast("Копия плана сохранена");
    } catch (err) {
      console.error(err);
      toast("Не удалось сохранить копию");
    }
  }

  const missingObjs = $derived(
    (project?.lastImport?.missingIds ?? [])
      .map((mid) => {
        const o = objects.find((x) => x.id === mid);
        return o ? { id: mid, o, num: objects.indexOf(o) + 1 } : null;
      })
      .filter((x): x is { id: string; o: PlanObject; num: number } => x !== null),
  );

  const ghost2Style = $derived.by(() => {
    if (!other || !project?.align || !gridRaster || gridRaster.kind !== "plants") return null;
    const al = project.align;
    const k = al.k;
    const left = ((al.ax1 - al.ax2 * k) / gridRaster.width) * 100;
    const top = ((al.ay1 - al.ay2 * k) / gridRaster.height) * 100;
    const width = (other.width * k / gridRaster.width) * 100;
    return `left:${left}%;top:${top}%;width:${width}%;`;
  });

  const showAlignCard = $derived(
    Boolean(!pendingNew && plants && other && (alignStage !== "none" || needAlign || misaligned)),
  );

  function alignDotStyle(pt: { x: number; y: number }, r: { width: number; height: number }) {
    return `left:${((pt.x / r.width) * 100).toFixed(2)}%;top:${((pt.y / r.height) * 100).toFixed(2)}%`;
  }

  $effect(() => {
    if (step === 1 && project && plants && other && !alignChecked && !alignBusy) void initAlign();
    if (step === 2 && project && !project.grid && !gridBusy && !gridDone) void ensureGrid();
    if (step === 3 && project && !project.objects && !ringsBusy && !ringsDone) void ensureRings();
  });

  function measureClick(e: MouseEvent) {
    if (!gridRaster) return;
    const el = e.currentTarget as SVGSVGElement;
    const rect = el.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * gridRaster.width;
    const y = ((e.clientY - rect.top) / rect.height) * gridRaster.height;
    if (scaleMode) {
      scalePts = scalePts.length >= 2 ? [{ x, y }] : [...scalePts, { x, y }];
      if (scalePts.length === 2) void applyScale();
      return;
    }
    if (!measuring || !grid) return;
    measurePts = measurePts.length >= 2 ? [{ x, y }] : [...measurePts, { x, y }];
  }

  async function applyScale() {
    if (!project || scalePts.length < 2) return;
    const a = scalePts[0]!;
    const b = scalePts[1]!;
    const px = Math.hypot(b.x - a.x, b.y - a.y);
    const dm = Number(scaleDistM);
    if (!(px > 5) || !(dm > 0)) {
      toast("Точки слишком близко или расстояние не задано");
      scalePts = [];
      return;
    }
    await saveCurrent({
      scale: { mpp: dm / px, distM: dm, ax: a.x, ay: a.y, bx: b.x, by: b.y },
      grid: null,
    });
    scaleMode = false;
    scalePts = [];
    toast(`Масштаб: 1 м = ${(px / dm).toFixed(1)} px`);
  }

  const measuredMeters = $derived.by(() => {
    if (!project || measurePts.length < 2) return null;
    const scale = project.grid ? project.cellMeters / project.grid.cellPx : (project.scale?.mpp ?? 0);
    if (!(scale > 0)) return null;
    const [a, b] = measurePts as [{ x: number; y: number }, { x: number; y: number }];
    return Math.hypot(b.x - a.x, b.y - a.y) * scale;
  });

  async function cellBy(delta: number) {
    if (!project) return;
    const next = Math.min(10, Math.max(0.5, Math.round((project.cellMeters + delta) * 2) / 2));
    await saveCurrent({ cellMeters: next });
  }

  async function setNorth(e: Event) {
    const value = Number((e.currentTarget as HTMLInputElement).value);
    await saveCurrent({ northDeg: value });
  }

  async function next() {
    if (step === 1) markHelpSeen();
    const target = Math.min(7, step + 1);
    await saveCurrent({ step: target });
    go(`#/plan/${id}/step/${target}`);
  }

  function back() {
    if (step > 1) go(`#/plan/${id}/step/${step - 1}`);
    else go("#/");
  }

  const objects = $derived<PlanObject[]>(project?.objects ?? []);
  const mpp = $derived(
    project ? (project.grid ? project.cellMeters / project.grid.cellPx : (project.scale?.mpp ?? 0)) : 0,
  );
  const origin = $derived(project?.grid ? { x: project.grid.offsetX, y: project.grid.offsetY } : { x: 0, y: 0 });
  const selected = $derived(objects.find((o) => o.id === selectedId) ?? null);
  const nPlants = $derived(objects.filter((o) => o.kind === "plant").length);
  const nPonds = $derived(objects.filter((o) => o.kind === "pond").length);
  const nPaths = $derived(objects.filter((o) => o.kind === "path").length);
  const nContours = $derived(objects.filter((o) => o.kind === "contour").length);
  const nBuildings = $derived(objects.filter((o) => o.kind === "building").length);
  const sel3Objs = $derived(objects.filter((o) => sel3Ids.includes(o.id)));
  const summary = $derived(
    [
      nPlants ? `Растений: ${nPlants}` : "",
      nPonds ? `прудов: ${nPonds}` : "",
      nPaths ? `дорожек и настилов: ${nPaths}` : "",
      nBuildings ? `зданий: ${nBuildings}` : "",
      nContours ? `контуров: ${nContours}` : "",
    ]
      .filter(Boolean)
      .join(" · ") || "Ничего не найдено",
  );
  const shortSummary = $derived(
    [
      nPlants ? `растений ${nPlants}` : "",
      nPonds ? `прудов ${nPonds}` : "",
      nPaths ? `дорожек ${nPaths}` : "",
      nBuildings ? `зданий ${nBuildings}` : "",
      nContours ? `контуров ${nContours}` : "",
    ]
      .filter(Boolean)
      .join(" · ") || "ничего не найдено",
  );
  const pending = $derived(
    objects.filter((o) => {
      if (o.confidence >= 0.6) return false;
      const li = project?.lastImport;
      return !li || li.newIds.includes(o.id);
    }),
  );
  const tooManyRings = $derived(objects.length > 45);
  const smallRings = $derived.by(() => {
    const pl = objects.filter((o) => o.kind === "plant");
    if (pl.length < 3) return false;
    const small = pl.filter((o) => o.diameterM < 0.35).length;
    return small / pl.length >= 0.6;
  });
  const reviewObj = $derived(pending.length ? pending[Math.min(reviewIdx, pending.length - 1)] : null);
  const reviewBox = $derived(reviewObj ? boxPx(reviewObj) : null);
  // размер подписей и ручек постоянный на экране при любом зуме
  const labelPx = $derived(Math.min(60, Math.max(9, 58 / zoom)));
  const handleR = $derived(Math.min(30, Math.max(5, 30 / zoom)));

  // ---------- шаг 4: типы и высоты ----------
  const sel4Objs = $derived(objects.filter((o) => sel4.includes(o.id)));
  const sel4First = $derived(sel4Objs[0] ?? null);
  const sel4Types = $derived.by(() => {
    const first = sel4First;
    if (!first) return OBJECT_TYPES;
    return OBJECT_TYPES.filter((x) => x.kinds.includes(first.kind));
  });
  const unconfirmed = $derived(objects.filter((o) => !o.heightConfirmed).length);
  const typeCounts = $derived.by(() => {
    const m: Record<string, number> = {};
    for (const o of objects) {
      const k = typeOf(o);
      m[k] = (m[k] ?? 0) + 1;
    }
    return m;
  });

  function typeOf(o: PlanObject): ObjectType {
    return o.type ?? defaultTypeFor(o);
  }

  function curType(): ObjectType {
    if (pend4) return pend4.type;
    const o = sel4First;
    return o ? typeOf(o) : "bush";
  }

  function curDrawingId(): string | undefined {
    if (pend4) return pend4.drawingId ?? defaultDrawingId(pend4.type);
    const o = sel4First;
    return o ? (o.drawingId ?? defaultDrawingId(typeOf(o))) : undefined;
  }

  /** рисунки для текущего типа: выбор показывается, если их больше одного (Б-4) */
  const drawings4 = $derived.by(() => {
    const type = curType();
    const list = lib7 ? Object.values(lib7.drawings).filter((d) => d.type === type) : [];
    return list.sort((a, b) => a.label.localeCompare(b.label, "ru"));
  });

  async function setDrawing(drawingId: string) {
    if (pend4) {
      pend4 = { ...pend4, drawingId };
      if (sel4First?.name) {
        await putName({
          name: sel4First.name,
          type: pend4.type,
          heightM: pend4.heightM,
          drawingId,
          updatedAt: new Date().toISOString(),
        });
        nameList = await allNames();
      }
      return;
    }
    await patchSel((o) => ({ ...o, drawingId }));
    await rememberNameDrawing();
  }

  /** выбор рисунка запоминается для названия (Б-4, С-14) */
  async function rememberNameDrawing() {
    const o = sel4First;
    if (!o?.name) return;
    const after = (project?.objects ?? []).find((x) => x.id === o.id);
    if (!after) return;
    const t = typeOf(after);
    await putName({
      name: after.name!,
      type: t,
      heightM: after.heightM ?? typeInfo(t).height,
      drawingId: after.drawingId ?? defaultDrawingId(t),
      updatedAt: new Date().toISOString(),
    });
    nameList = await allNames();
  }
  function curHeight(): number {
    if (pend4) return pend4.heightM;
    const o = sel4First;
    return o ? (o.heightM ?? typeInfo(typeOf(o)).height) : 0;
  }
  function curNow(): number {
    if (pend4 && pend4.heightNowM != null) return pend4.heightNowM;
    const o = sel4First;
    if (!o) return 0;
    return o.heightNowM ?? ratioHeightNow(o) ?? (o.heightM ?? typeInfo(typeOf(o)).height);
  }
  function curConf(): boolean {
    return pend4 ? pend4.heightConfirmed : Boolean(sel4First?.heightConfirmed);
  }
  function curNowConf(): boolean {
    return pend4 ? Boolean(pend4.heightNowConfirmed) : Boolean(sel4First?.heightNowConfirmed);
  }

  function fmtM(n: number): string {
    return (Math.round(n * 10) / 10).toFixed(1).replace(".", ",");
  }

  function heightText(o: PlanObject): string {
    const h = o.heightM ?? typeInfo(typeOf(o)).height;
    const q = o.heightConfirmed ? "" : " ?";
    if (o.kind === "plant" && o.innerDiameterPx) {
      const n = o.heightNowM ?? ratioHeightNow(o) ?? h;
      return `${fmtM(h)}${q} / ${fmtM(n)} м`;
    }
    return `${fmtM(h)}${q} м`;
  }

  function s4size(o: PlanObject): string {
    if (o.kind === "plant") return `крона ${fmt(o.diameterM)} м`;
    if (o.kind === "path") return `ширина ${fmt(o.widthM ?? 0)} м`;
    if (o.polygonPx) {
      const b = boxPx(o);
      return `${fmt(b.w * mpp)} × ${fmt(b.h * mpp)} м`;
    }
    return "";
  }

  function s4sizeText(): string {
    if (!sel4Objs.length) return "";
    if (sel4Objs.length === 1) return `№ ${objects.indexOf(sel4Objs[0]!) + 1} · ${s4size(sel4Objs[0]!)}`;
    const sizes = sel4Objs.map((o) => sizePx(o) * mpp);
    const lo = Math.min(...sizes);
    const hi = Math.max(...sizes);
    return lo === hi ? `размер ${fmt(lo)} м` : `размер ${fmt(lo)}–${fmt(hi)} м`;
  }

  async function patchSel(fn: (o: PlanObject) => PlanObject) {
    if (!sel4.length) return;
    remember();
    const ids = new Set(sel4);
    await saveCurrent({ objects: objects.map((o) => (ids.has(o.id) ? fn(o) : o)) });
  }

  async function ensureTypes() {
    if (!project?.objects) return;
    let changed = false;
    const next = objects.map((o) => {
      if (o.type) {
        // старый план: рисунок закрепляется за объектом один раз (Б-5, С-12)
        if (!o.drawingId && defaultDrawingId(o.type)) {
          changed = true;
          return { ...o, drawingId: defaultDrawingId(o.type) };
        }
        return o;
      }
      changed = true;
      const type = defaultTypeFor(o);
      const h = typeInfo(type).height;
      const withH: PlanObject = {
        ...o,
        type,
        heightM: h,
        heightConfirmed: false,
        drawingId: o.drawingId ?? defaultDrawingId(type),
      };
      if (o.kind === "plant" && o.innerDiameterPx) {
        withH.heightNowM = ratioHeightNow(withH) ?? h;
        withH.heightNowConfirmed = false;
      }
      return withH;
    });
    if (changed) await saveCurrent({ objects: next });
    if (step === 4 && !sel4.length) {
      const first = (project?.objects ?? []).find((o) => !o.heightConfirmed);
      if (first) await focusSel4(first);
    }
  }

  async function loadNames() {
    if (namesLoaded) return;
    namesLoaded = true;
    nameList = await allNames();
  }

  $effect(() => {
    if (step === 4 && project?.objects && project.objects.length) {
      if (!typesDone) {
        typesDone = true;
        void ensureTypes();
      }
      void loadNames();
    } else {
      typesDone = false;
    }
    if (step !== 4 && sel4.length) {
      sel4 = [];
      pend4 = null;
    }
    if (step !== 3 && sel3Ids.length) sel3Ids = [];
    if (step !== 3 && box3) box3 = null;
  });

  $effect(() => {
    if (step === 4) nameDraft = sel4First?.name ?? "";
  });

  async function focusSel4(o: PlanObject) {
    pend4 = null;
    sel4 = [o.id];
    if (window.innerWidth >= 900) return;
    await tick();
    const sheet = document.querySelector(".s4-panel") as HTMLElement | null;
    const bottom = sheet ? sheet.getBoundingClientRect().top - 8 : undefined;
    focusOn(o, bottom, { spanM: 3.6, maxZoom: 8 });
  }

  async function setType(type: ObjectType) {
    const info = typeInfo(type);
    if (pend4) {
      const base = sel4First;
      const next = { ...pend4, type, drawingId: defaultDrawingId(type) };
      if (!pend4.heightConfirmed) {
        next.heightM = info.height;
        if (base?.kind === "plant" && base.innerDiameterPx) {
          next.heightNowM = ratioHeightNow({ ...base, heightM: info.height }) ?? info.height;
        }
      }
      pend4 = next;
      return;
    }
    await patchSel((o) => {
      if (typeOf(o) === type) return o;
      const next: PlanObject = { ...o, type, drawingId: defaultDrawingId(type) };
      if (!o.heightConfirmed) {
        next.heightM = info.height;
        if (o.kind === "plant" && o.innerDiameterPx) next.heightNowM = ratioHeightNow(next) ?? info.height;
      }
      return next;
    });
  }

  async function bumpHeight(target: "adult" | "now", delta: number) {
    if (pend4) {
      if (target === "adult") {
        const h = Math.min(30, Math.max(0, Math.round((pend4.heightM + delta) * 10) / 10));
        const base = sel4First;
        const next = { ...pend4, heightM: h, heightConfirmed: true };
        if (base?.kind === "plant" && base.innerDiameterPx && !pend4.heightNowConfirmed) {
          next.heightNowM = ratioHeightNow({ ...base, heightM: h }) ?? h;
        }
        pend4 = next;
      } else {
        const h = Math.min(30, Math.max(0, Math.round((curNow() + delta) * 10) / 10));
        pend4 = { ...pend4, heightNowM: h, heightNowConfirmed: true };
      }
      return;
    }
    await patchSel((o) => {
      if (target === "adult") {
        const cur = o.heightM ?? typeInfo(typeOf(o)).height;
        const h = Math.min(30, Math.max(0, Math.round((cur + delta) * 10) / 10));
        const next: PlanObject = { ...o, heightM: h, heightConfirmed: true };
        if (o.kind === "plant" && o.innerDiameterPx && !o.heightNowConfirmed) {
          next.heightNowM = ratioHeightNow(next) ?? h;
        }
        return next;
      }
      const cur = o.heightNowM ?? ratioHeightNow(o) ?? (o.heightM ?? typeInfo(typeOf(o)).height);
      const h = Math.min(30, Math.max(0, Math.round((cur + delta) * 10) / 10));
      return { ...o, heightNowM: h, heightNowConfirmed: true };
    });
  }

  async function setHeightValue(target: "adult" | "now", raw: string) {
    const v = Number(raw.replace(",", ".").replace(/[^\d.]/g, ""));
    if (!Number.isFinite(v)) return;
    const h = Math.min(30, Math.max(0, Math.round(v * 10) / 10));
    if (pend4) {
      if (target === "adult") {
        const base = sel4First;
        const next = { ...pend4, heightM: h, heightConfirmed: true };
        if (base?.kind === "plant" && base.innerDiameterPx && !pend4.heightNowConfirmed) {
          next.heightNowM = ratioHeightNow({ ...base, heightM: h }) ?? h;
        }
        pend4 = next;
      } else {
        pend4 = { ...pend4, heightNowM: h, heightNowConfirmed: true };
      }
      return;
    }
    await patchSel((o) => {
      if (target === "adult") {
        const next: PlanObject = { ...o, heightM: h, heightConfirmed: true };
        if (o.kind === "plant" && o.innerDiameterPx && !o.heightNowConfirmed) {
          next.heightNowM = ratioHeightNow(next) ?? h;
        }
        return next;
      }
      return { ...o, heightNowM: h, heightNowConfirmed: true };
    });
  }

  async function confirmHeights() {
    if (pend4) {
      const base = sel4First;
      const next = { ...pend4, heightConfirmed: true };
      if (base?.kind === "plant" && base.innerDiameterPx) {
        next.heightNowM = pend4.heightNowM ?? ratioHeightNow({ ...base, heightM: pend4.heightM }) ?? pend4.heightM;
        next.heightNowConfirmed = true;
      }
      pend4 = next;
      return;
    }
    await patchSel((o) => {
      const next: PlanObject = { ...o, heightConfirmed: true };
      if (o.kind === "plant" && o.innerDiameterPx) {
        next.heightNowM = o.heightNowM ?? ratioHeightNow(o) ?? undefined;
        next.heightNowConfirmed = true;
      }
      return next;
    });
  }

  async function commitName() {
    const name = nameDraft.trim();
    const rec = nameList.find((n) => n.name.toLowerCase() === name.toLowerCase());
    await patchSel((o) => {
      if (rec) {
        return {
          ...o,
          name: rec.name,
          type: rec.type,
          heightM: rec.heightM,
          heightConfirmed: true,
          drawingId: rec.drawingId ?? o.drawingId ?? defaultDrawingId(rec.type),
        };
      }
      return { ...o, name: name || undefined };
    });
    if (name && sel4First) {
      const after = (project?.objects ?? []).find((o) => o.id === sel4First?.id);
      if (after) {
        const t = typeOf(after);
        await putName({
          name,
          type: t,
          heightM: after.heightM ?? typeInfo(t).height,
          drawingId: after.drawingId ?? defaultDrawingId(t),
          updatedAt: new Date().toISOString(),
        });
        nameList = await allNames();
      }
    }
  }

  async function focusSelected4() {
    const o = sel4First;
    if (!o) return;
    await tick();
    const sheet = document.querySelector(".s4-panel") as HTMLElement | null;
    const bottom = sheet ? sheet.getBoundingClientRect().top - 8 : undefined;
    focusOn(o, bottom, { spanM: 3.6, maxZoom: 8 });
  }

  async function continueReview() {
    const first = objects.find((o) => !o.heightConfirmed) ?? objects[0] ?? null;
    if (first) await focusSel4(first);
  }

  async function closeSel4() {
    if (pend4) {
      const p = pend4;
      const ids = new Set(sel4);
      remember();
      await saveCurrent({
        objects: objects.map((o) => {
          if (!ids.has(o.id)) return o;
          const next: PlanObject = {
            ...o,
            type: p.type,
            heightM: p.heightM,
            drawingId: p.drawingId ?? o.drawingId ?? defaultDrawingId(p.type),
            heightConfirmed: p.heightConfirmed,
          };
          if (o.kind === "plant" && o.innerDiameterPx) {
            next.heightNowM = p.heightNowM ?? ratioHeightNow({ ...o, heightM: p.heightM }) ?? undefined;
            next.heightNowConfirmed = Boolean(p.heightNowConfirmed);
          }
          return next;
        }),
      });
      pend4 = null;
      const doneIds = ids;
      const nextOne = (project?.objects ?? []).find(
        (o) => !o.heightConfirmed && !doneIds.has(o.id),
      );
      if (nextOne) {
        await focusSel4(nextOne);
      } else {
        sel4 = [];
        toast("Применено к выбранным");
      }
      return;
    }
    await commitName();
    const done = sel4First?.id;
    const nextOne = objects.find((o) => !o.heightConfirmed && o.id !== done) ?? null;
    if (nextOne) {
      await focusSel4(nextOne);
    } else {
      sel4 = [];
      if (unconfirmed === 0) toast("Все высоты подтверждены");
    }
  }

  // ---------- шаг 5: откуда смотрим ----------
  let vdrag = $state<ViewConfig | null>(null);
  let loupe = $state<{ cx: number; cy: number; px: number; py: number; z: number } | null>(null);
  let box3 = $state<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  let sel3Ids = $state<string[]>([]);
  let draft5 = $state<{
    from?: ViewPoint;
    to?: ViewPoint;
    fromObjId?: string;
    toObjId?: string;
  } | null>(null);
  let pickTarget = $state<"from" | "to">("from");
  const viewCfg = $derived<ViewConfig | null>(vdrag ?? project?.view ?? null);
  const vpts = $derived(viewCfg ? resolveView(viewCfg, objects) : null);
  const vdist = $derived(vpts ? dist(vpts.from, vpts.to) : 0);
  const toLabel = $derived.by(() => {
    const v = viewCfg;
    if (!v) return "«цель»";
    const o = v.toObjId ? objects.find((x) => x.id === v.toObjId) : null;
    return o ? `«${o.name ?? typeInfo(o.type).label}»` : "цели";
  });
  const insideEye = $derived(vpts && !vdrag ? findInside(objects, vpts.from) : null);
  const tooFar = $derived(viewCfg ? vdist > viewCfg.depthM + 0.05 : false);
  const vFovHalf = $derived((VIEW_FOV / 2) * (Math.PI / 180));
  const vLabelPx = $derived(Math.min(46, Math.max(12, 30 / zoom)));
  const vPtR = $derived(Math.min(30, Math.max(8, 20 / zoom)));

  function mToPx(q: ViewPoint): { x: number; y: number } {
    return { x: origin.x + q.x / Math.max(mpp, 1e-6), y: origin.y + q.y / Math.max(mpp, 1e-6) };
  }

  const sector = $derived.by(() => {
    if (!vpts || !viewCfg || !gridRaster) return null;
    const a = mToPx(vpts.from);
    const b = mToPx(vpts.to);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    if (len < 1e-6) return null;
    const ang = Math.atan2(dy, dx);
    const r = viewCfg.depthM / Math.max(mpp, 1e-6);
    const N = 20;
    const pts: { x: number; y: number }[] = [a];
    for (let i = 0; i <= N; i++) {
      const tt = ang - vFovHalf + (2 * vFovHalf * i) / N;
      pts.push({ x: a.x + Math.cos(tt) * r, y: a.y + Math.sin(tt) * r });
    }
    const d = pts.map((q, i) => `${i ? "L" : "M"}${q.x.toFixed(1)} ${q.y.toFixed(1)}`).join(" ") + " Z";
    const left = { x: a.x + Math.cos(ang - vFovHalf) * r, y: a.y + Math.sin(ang - vFovHalf) * r };
    const right = { x: a.x + Math.cos(ang + vFovHalf) * r, y: a.y + Math.sin(ang + vFovHalf) * r };
    return { d, a, b, left, right, r, len, within: len <= r };
  });

  function ptInPoly(pt: { x: number; y: number }, poly: { x: number; y: number }[]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i]!;
      const b = poly[j]!;
      if (a.y > pt.y !== b.y > pt.y && pt.x < ((b.x - a.x) * (pt.y - a.y)) / (b.y - a.y) + a.x)
        inside = !inside;
    }
    return inside;
  }

  function hitObjectAt(pt: { x: number; y: number }): PlanObject | null {
    for (let i = objects.length - 1; i >= 0; i--) {
      const o = objects[i]!;
      if (o.kind === "plant") {
        if (Math.hypot(pt.x - o.cxPx, pt.y - o.cyPx) <= o.diameterPx / 2 + 4) return o;
      } else if (o.polygonPx && o.polygonPx.length > 2) {
        if (ptInPoly(pt, o.polygonPx)) return o;
      } else if (Math.hypot(pt.x - o.cxPx, pt.y - o.cyPx) <= Math.max(o.diameterPx / 2, 10)) {
        return o;
      }
    }
    return null;
  }

  async function pickAt(imgPt: { x: number; y: number }) {
    if (!project) return;
    const o = hitObjectAt(imgPt);
    const m = { x: (imgPt.x - origin.x) * mpp, y: (imgPt.y - origin.y) * mpp };
    const which = pickTarget;
    const cur = project.view;
    if (cur) {
      if (which === "from") {
        await setView(o ? { fromObjId: o.id, from: m } : { from: m, fromObjId: undefined });
      } else {
        await setView(o ? { toObjId: o.id, to: m } : { to: m, toObjId: undefined });
      }
      pickTarget = which === "from" ? "to" : "from";
      return;
    }
    const d = { ...(draft5 ?? {}) };
    if (which === "from") {
      d.from = m;
      d.fromObjId = o?.id;
    } else {
      d.to = m;
      d.toObjId = o?.id;
    }
    draft5 = d;
    if (d.from && d.to) {
      const base: ViewConfig = {
        from: d.from,
        to: d.to,
        depthM: DEPTH_DEFAULT,
        age: "adult",
        mode: "objects",
        fromObjId: d.fromObjId,
        toObjId: d.toObjId,
        offsetM: OFFSET_DEFAULT,
      };
      const p = resolveView(base, objects);
      await saveCurrent({ view: { ...base, from: p.from, to: p.to } });
      draft5 = null;
      pickTarget = "from";
    } else {
      pickTarget = "to";
    }
  }

  async function setView(patch: Partial<ViewConfig>) {
    if (!project) return;
    let base = project.view ?? null;
    if (!base) {
      const b = planBounds(objects);
      const cx = (b.x0 + b.x1) / 2;
      const cy = (b.y0 + b.y1) / 2;
      base = {
        from: draft5?.from ?? { x: cx, y: cy + 2 },
        to: draft5?.to ?? { x: cx, y: cy - 2 },
        depthM: DEPTH_DEFAULT,
        age: "adult",
        mode: "objects",
        fromObjId: draft5?.fromObjId,
        toObjId: draft5?.toObjId,
        offsetM: OFFSET_DEFAULT,
      };
    }
    const next = { ...base, ...patch };
    const p = resolveView(next, objects);
    draft5 = null;
    await saveCurrent({ view: { ...next, from: p.from, to: p.to } });
  }

  function setMeters(which: "from" | "to", axis: "x" | "y", raw: string) {
    if (!viewCfg) return;
    const v = Number(raw.replace(",", ".").replace(/[^\d.-]/g, ""));
    if (!Number.isFinite(v)) return;
    const pt = { ...(viewCfg[which]), [axis]: Math.round(v * 100) / 100 };
    if (which === "from") void setView({ from: pt, fromObjId: undefined });
    else void setView({ to: pt, toObjId: undefined });
  }

  function pickObj(which: "from" | "to", raw: string) {
    const idv = raw || undefined;
    void setView(which === "from" ? { fromObjId: idv } : { toObjId: idv });
  }

  function bumpOffset(delta: number) {
    if (!viewCfg) return;
    const cur = viewCfg.offsetM ?? OFFSET_DEFAULT;
    const v = Math.min(20, Math.max(0, Math.round((cur + delta) * 10) / 10));
    void setView({ offsetM: v });
  }

  function setDepthValue(raw: string) {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    void setView({ depthM: Math.min(DEPTH_MAX, Math.max(DEPTH_MIN, Math.round(v))) });
  }

  function raiseDepth() {
    if (!viewCfg) return;
    void setView({ depthM: Math.min(DEPTH_MAX, Math.max(DEPTH_MIN, Math.ceil(vdist))) });
  }

  function moveEyeOut() {
    if (!viewCfg || !vpts || !insideEye) return;
    const from = edgePoint(insideEye, vpts.to, viewCfg.offsetM ?? OFFSET_DEFAULT);
    void setView({ from, fromObjId: undefined });
  }

  // ---------- шаг 6: объёмы ----------
  let s6sel = $state<string | null>(null);
  const eyeH6 = $derived(viewCfg?.eyeH ?? EYE_DEFAULT);
  const fov6 = $derived(viewCfg?.fov ?? FOV_DEFAULT);
  const hidden6 = $derived(viewCfg?.hidden ?? []);
  const scene6 = $derived(
    viewCfg && project?.objects?.length
      ? buildScene(project.objects, viewCfg, { eyeHeight: eyeH6, fov: fov6 })
      : null,
  );
  const sel6 = $derived(s6sel ? (objects.find((o) => o.id === s6sel) ?? null) : null);
  const sel6n = $derived(sel6 ? objects.findIndex((o) => o.id === sel6.id) + 1 : 0);

  function tapScene(e: PointerEvent) {
    if (!scene6) return;
    const svg = e.currentTarget as SVGSVGElement;
    const r = svg.getBoundingClientRect();
    const x = ((e.clientX - r.left) / Math.max(1, r.width)) * IMG_W;
    const y = ((e.clientY - r.top) / Math.max(1, r.height)) * IMG_H;
    const id = hitFace(scene6, x, y);
    s6sel = id;
  }

  function setEyeH(raw: string) {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    void setView({ eyeH: Math.min(EYE_MAX, Math.max(EYE_MIN, Math.round(v * 10) / 10)) });
  }

  function setFov6(raw: string) {
    const v = Number(raw);
    if (!Number.isFinite(v)) return;
    void setView({ fov: Math.min(FOV_MAX, Math.max(FOV_MIN, Math.round(v))) });
  }

  function hideInView(id: string) {
    s6sel = null;
    if (!hidden6.includes(id)) void setView({ hidden: [...hidden6, id] });
  }

  function unhideAll() {
    void setView({ hidden: [] });
  }

  async function setHeight6(o: PlanObject, raw: number) {
    if (!Number.isFinite(raw) || !project?.objects) return;
    const h = Math.round(Math.min(30, Math.max(0.05, raw)) * 100) / 100;
    const age = viewCfg?.age ?? "adult";
    const next = project.objects.map((x) => {
      if (x.id !== o.id) return x;
      if (age === "now") return { ...x, heightNowM: h, heightNowConfirmed: true };
      const prev = x.heightM ?? typeInfo(x.type ?? defaultTypeFor(x)).height;
      const ratio = prev > 0 && x.heightNowM != null ? x.heightNowM / prev : null;
      return {
        ...x,
        heightM: h,
        heightConfirmed: true,
        ...(ratio != null ? { heightNowM: Math.round(h * ratio * 100) / 100 } : {}),
      };
    });
    await saveCurrent({ objects: next });
  }

  function setHeight6Text(o: PlanObject, raw: string) {
    const v = Number(raw.replace(",", ".").replace(/[^\d.-]/g, ""));
    if (Number.isFinite(v)) void setHeight6(o, v);
  }

  function bump6(o: PlanObject, delta: number) {
    const cur = objHeight(o, viewCfg?.age ?? "adult");
    void setHeight6(o, Math.round((cur + delta) * 100) / 100);
  }

  // ---------- шаг 7: скетч и виды плана ----------
  let s7mode = $state<"sketch" | "volumes">("sketch");
  let fs7 = $state(false);
  let lib7 = $state<Library | null>(null);
  let s7busy = $state(false);
  let sketchMeta7 = $state<SketchRecord | null>(null);
  const sig7 = $derived(project ? planSignature(project) : "");
  const views7 = $derived(project?.views ?? []);
  const pic7 = $derived(
    viewCfg && project?.objects?.length
      ? buildPictureSvg(project.objects, viewCfg, {
          eyeHeight: viewCfg.eyeH ?? EYE_DEFAULT,
          fov: viewCfg.fov ?? FOV_DEFAULT,
          width: 800,
          height: 600,
          mode: s7mode,
          lib: lib7,
        })
      : "",
  );

  $effect(() => {
    if ((step === 4 || step === 7) && !lib7) {
      loadLibrary()
        .then((l) => (lib7 = l))
        .catch(() => {});
    }
  });

  // шаг 7: текущий вид из шага 5 сохраняется как новый вид плана, если его ещё нет
  $effect(() => {
    if (step === 7 && project && project.view) {
      const v = project.views ?? [];
      if (!v.some((x) => sameCfg(x.cfg, project.view!))) {
        const now = Date.now();
        void saveCurrent({
          views: [
            ...v,
            {
              id: crypto.randomUUID(),
              name: `Вид ${v.length + 1}`,
              cfg: { ...project.view },
              sig: planSignature(project),
              createdAt: now,
              updatedAt: now,
            },
          ],
        });
      }
    }
  });

  $effect(() => {
    if (step !== 7 || !project || !viewCfg) {
      sketchMeta7 = null;
      return;
    }
    const v = (project.views ?? []).find((x) => sameCfg(x.cfg, viewCfg));
    if (!v) {
      sketchMeta7 = null;
      return;
    }
    const id = `${project.id}:${v.id}`;
    void getSketch(id).then((rec) => (sketchMeta7 = rec ?? null)).catch(() => (sketchMeta7 = null));
  });

  function currentView7() {
    return views7.find((x) => viewCfg && sameCfg(x.cfg, viewCfg)) ?? null;
  }

  async function saveSketch7(blob: Blob) {
    const v = currentView7();
    if (!v || !project) return;
    const id = `${project.id}:${v.id}`;
    const rec: SketchRecord = {
      id,
      projectId: project.id,
      viewId: v.id,
      name: v.name,
      png: blob,
      width: EXPORT_W,
      height: EXPORT_H,
      bytes: blob.size,
      createdAt: new Date().toISOString(),
    };
    try {
      await putSketch(rec);
      sketchMeta7 = rec;
    } catch {
      toast("Не удалось сохранить скетч в план");
    }
  }

  function sameCfg(a: ViewConfig, b: ViewConfig): boolean {
    return (
      a.depthM === b.depthM &&
      a.age === b.age &&
      Math.abs(a.from.x - b.from.x) < 0.02 &&
      Math.abs(a.from.y - b.from.y) < 0.02 &&
      Math.abs(a.to.x - b.to.x) < 0.02 &&
      Math.abs(a.to.y - b.to.y) < 0.02 &&
      (a.eyeH ?? EYE_DEFAULT) === (b.eyeH ?? EYE_DEFAULT) &&
      (a.fov ?? FOV_DEFAULT) === (b.fov ?? FOV_DEFAULT) &&
      (a.hidden ?? []).join(",") === (b.hidden ?? []).join(",")
    );
  }

  /** «Новый вид»: сохраняем текущий вид и возвращаемся на шаг 5 —
   *  два тапа задают новый вид, прежний остаётся в списке. */
  async function newView7() {
    if (!project?.view) return;
    const v = project.views ?? [];
    const now = Date.now();
    const views = v.some((x) => sameCfg(x.cfg, project.view!))
      ? v
      : [
          ...v,
          {
            id: crypto.randomUUID(),
            name: `Вид ${v.length + 1}`,
            cfg: { ...project.view },
            sig: sig7,
            createdAt: now,
            updatedAt: now,
          },
        ];
    const pid = project.id;
    await saveCurrent({ views, view: null, step: 5 });
    go(`#/plan/${pid}/step/5`);
  }

  function pickView7(id: string) {
    const v = views7.find((x) => x.id === id);
    if (!v) return;
    void saveCurrent({ view: { ...v.cfg } });
  }

  function renameView7(id: string, name: string) {
    const n = name.trim().slice(0, 60) || "Вид";
    void saveCurrent({ views: views7.map((x) => (x.id === id ? { ...x, name: n } : x)) });
  }

  function copyView7(id: string) {
    const v = views7.find((x) => x.id === id);
    if (!v) return;
    const now = Date.now();
    void saveCurrent({
      views: [
        ...views7,
        { ...v, id: crypto.randomUUID(), name: `${v.name} копия`, createdAt: now, updatedAt: now },
      ],
    });
  }

  function deleteView7(id: string) {
    if (project) void deleteSketch(`${project.id}:${id}`).catch(() => {});
    void saveCurrent({ views: views7.filter((x) => x.id !== id) });
  }

  function refreshView7(id: string) {
    void saveCurrent({
      views: views7.map((x) => (x.id === id ? { ...x, sig: sig7, updatedAt: Date.now() } : x)),
    });
  }

  function refreshAllViews7() {
    const now = Date.now();
    void saveCurrent({
      views: views7.map((x) => (x.sig !== sig7 ? { ...x, sig: sig7, updatedAt: now } : x)),
    });
  }

  async function makePng7(): Promise<Blob | null> {
    if (!project || !viewCfg || !project.objects?.length) return null;
    const svg = buildPictureSvg(project.objects, viewCfg, {
      eyeHeight: viewCfg.eyeH ?? EYE_DEFAULT,
      fov: viewCfg.fov ?? FOV_DEFAULT,
      width: EXPORT_W,
      height: EXPORT_H,
      mode: s7mode,
      lib: lib7,
    });
    const url = URL.createObjectURL(new Blob([svg], { type: "image/svg+xml;charset=utf-8" }));
    try {
      const img = new Image();
      await new Promise<void>((res, rej) => {
        img.onload = () => res();
        img.onerror = () => rej(new Error("svg"));
        img.src = url;
      });
      const c = document.createElement("canvas");
      c.width = EXPORT_W;
      c.height = EXPORT_H;
      const ctx = c.getContext("2d");
      if (!ctx) return null;
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, EXPORT_W, EXPORT_H);
      ctx.drawImage(img, 0, 0, EXPORT_W, EXPORT_H);
      return await new Promise<Blob | null>((res) => c.toBlob(res, "image/png"));
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  function fileName7(): string {
    const v = views7.find((x) => viewCfg && sameCfg(x.cfg, viewCfg));
    const n = (v?.name ?? "скетч")
      .toLowerCase()
      .replace(/[^a-zа-яё0-9]+/gi, "-")
      .replace(/^-+|-+$/g, "");
    return `sketch-${n || "vid"}.png`;
  }

  async function download7() {
    if (s7busy) return;
    s7busy = true;
    try {
      const b = await makePng7();
      if (!b) {
        toast("Не удалось собрать PNG");
        return;
      }
      await saveSketch7(b);
      const url = URL.createObjectURL(b);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName7();
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast("PNG 3200 × 2400 сохранён");
    } catch {
      toast("Не удалось собрать PNG");
    } finally {
      s7busy = false;
    }
  }

  async function share7() {
    if (s7busy) return;
    s7busy = true;
    try {
      const b = await makePng7();
      if (!b) {
        toast("Не удалось собрать PNG");
        return;
      }
      const file = new File([b], fileName7(), { type: "image/png" });
      const nav = navigator as Navigator & {
        canShare?: (d: { files: File[] }) => boolean;
        share?: (d: { files?: File[]; title?: string }) => Promise<void>;
      };
      if (nav.canShare?.({ files: [file] }) && nav.share) {
        try {
          await nav.share({ files: [file], title: "Скетч сада" });
        } catch {
          /* пользователь закрыл окно «Поделиться» */
        }
        return;
      }
      const url = URL.createObjectURL(b);
      const a = document.createElement("a");
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 5000);
      toast("PNG сохранён — можно отправить");
    } catch {
      toast("Не удалось собрать PNG");
    } finally {
      s7busy = false;
    }
  }

  async function selectSimilar() {
    const base = sel4First;
    if (!base) return;
    const t = typeOf(base);
    const s0 = sizePx(base);
    const ids = new Set(
      objects
        .filter((o) => typeOf(o) === t && Math.abs(sizePx(o) - s0) / Math.max(s0, 1) <= 0.25)
        .map((o) => o.id),
    );
    ids.add(base.id);
    // только выбираем; значения применяются кнопкой «Готово»
    sel4 = [...ids];
    pend4 = {
      type: t,
      heightM: base.heightM ?? typeInfo(t).height,
      heightNowM: base.heightNowM,
      heightConfirmed: base.heightConfirmed ?? false,
      heightNowConfirmed: base.heightNowConfirmed,
    };
    toast(`Похожих на № ${objects.indexOf(base) + 1}: ${ids.size}. Проверьте и нажмите «Готово»`);
  }

  /** UX-5: «Похожие» на шаге 3 — выделяет объекты того же вида и размера */
  function selectSimilar3() {
    const base = selected;
    if (!base) return;
    const t = base.type ?? defaultTypeFor(base);
    const s0 = sizePx(base);
    const a0 = base.areaM2 ?? 0;
    const same = objects.filter((o) => {
      if ((o.type ?? defaultTypeFor(o)) !== t) return false;
      if (base.kind === "plant") return Math.abs(sizePx(o) - s0) / Math.max(s0, 1) <= 0.25;
      if (a0 > 0) return Math.abs((o.areaM2 ?? 0) - a0) / a0 <= 0.3;
      return o.kind === base.kind;
    });
    sel3Ids = same.map((o) => o.id);
    toast(`Похожих на № ${objects.indexOf(base) + 1}: ${same.length} — кнопки группы внизу`);
  }

  async function deleteSelected3() {
    if (!sel3Ids.length) return;
    const ids = new Set(sel3Ids);
    remember();
    await saveCurrent({ objects: objects.filter((o) => !ids.has(o.id)) });
    toast(`Удалено: ${ids.size}`);
    sel3Ids = [];
    selectedId = null;
  }

  async function resizeSelected3(k: number) {
    if (!sel3Ids.length) return;
    const ids = new Set(sel3Ids);
    remember();
    await saveCurrent({
      objects: objects.map((o) => {
        if (!ids.has(o.id) || o.kind !== "plant") return o;
        return {
          ...o,
          diameterPx: o.diameterPx * k,
          diameterM: o.diameterM * k,
          innerDiameterPx: o.innerDiameterPx != null ? o.innerDiameterPx * k : undefined,
          innerDiameterM: o.innerDiameterM != null ? o.innerDiameterM * k : undefined,
          manual: true,
        };
      }),
    });
  }

  function toImg(e: PointerEvent): { x: number; y: number } | null {
    if (!gridRaster) return null;
    const el = e.currentTarget as SVGSVGElement;
    const rect = el.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * gridRaster.width,
      y: ((e.clientY - rect.top) / rect.height) * gridRaster.height,
    };
  }

  function hitObject(x: number, y: number): PlanObject | null {
    const tol = Math.max(30, (gridRaster?.width ?? 1640) * 0.03);
    let best: PlanObject | null = null;
    let bestD = Infinity;
    for (const o of objects) {
      if (o.kind !== "plant") continue;
      const d = Math.hypot(o.cxPx - x, o.cyPx - y);
      if (d <= Math.max(o.diameterPx / 2, tol) && d < bestD) {
        best = o;
        bestD = d;
      }
    }
    return best;
  }

  function pointInPoly(x: number, y: number, poly: { x: number; y: number }[]): boolean {
    let inside = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i]!;
      const b = poly[j]!;
      if (a.y > y !== b.y > y && x < ((b.x - a.x) * (y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
    }
    return inside;
  }

  function hitShape(x: number, y: number): PlanObject | null {
    for (const o of objects) {
      if (o.kind === "plant" || !o.polygonPx) continue;
      if (pointInPoly(x, y, o.polygonPx)) return o;
    }
    return null;
  }

  function fmt(n: number): string {
    return n.toFixed(1).replace(".", ",");
  }

  function bboxM(o: PlanObject): { w: number; h: number } | null {
    const p = o.polygonM ?? o.polygonPx ?? [];
    if (!p.length) return null;
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const q of p) {
      if (q.x < minX) minX = q.x;
      if (q.x > maxX) maxX = q.x;
      if (q.y < minY) minY = q.y;
      if (q.y > maxY) maxY = q.y;
    }
    return { w: maxX - minX, h: maxY - minY };
  }

  function sizeLabel(o: PlanObject): string {
    if (o.kind === "plant") {
      const now = o.innerDiameterPx ? ` · сейчас ${fmt(o.innerDiameterM ?? 0)} м` : "";
      return `круг ${fmt(o.diameterM)} м${now}`;
    }
    if (o.kind === "building") {
      const b = bboxM(o);
      return b ? `${fmt(b.w)} × ${fmt(b.h)} м` : "";
    }
    if (o.kind === "path") return `ширина ${fmt(o.widthM ?? 0)} м`;
    return `площадь ${fmt(o.areaM2 ?? 0)} м²`;
  }

  function canvasStyle(): string {
    if (!gridRaster || !s0) return `transform: translate(${panX}px, ${panY}px) scale(${zoom});`;
    const w = (gridRaster.width * s0).toFixed(2);
    const h = (gridRaster.height * s0).toFixed(2);
    return `width:${w}px;height:${h}px;transform: translate(${panX}px, ${panY}px) scale(${zoom});`;
  }

  function centerView() {
    if (!gridRaster || !wrapW || !s0) return;
    zoom = 1;
    panX = (wrapW - gridRaster.width * s0) / 2;
    panY = (wrapW - gridRaster.height * s0) / 2;
  }

  $effect(() => {
    if (wrapW && gridRaster) {
      centerView();
    }
  });

  function polyArea(poly: { x: number; y: number }[]): number {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const a = poly[i]!;
      const b = poly[(i + 1) % poly.length]!;
      s += a.x * b.y - b.x * a.y;
    }
    return Math.abs(s) / 2;
  }

  function zoomAt(factor: number, cx: number, cy: number) {
    cancelAnimationFrame(anim);
    const next = Math.min(6, Math.max(0.7, zoom * factor));
    const k = next / zoom;
    panX = cx - (cx - panX) * k;
    panY = cy - (cy - panY) * k;
    zoom = next;
  }

  function zoomBy(factor: number) {
    const el = document.querySelector(".plan-wrap");
    if (!el) return;
    const r = el.getBoundingClientRect();
    zoomAt(factor, r.width / 2, r.height / 2);
  }

  function resetView() {
    cancelAnimationFrame(anim);
    centerView();
  }

  function capture(e: PointerEvent) {
    try {
      (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
    } catch {
      /* указатель уже отпущен */
    }
  }

  async function onPlanPointerDown(e: PointerEvent) {
    if ((step !== 3 && step !== 4 && step !== 5) || !project) return;
    activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (activePointers.size === 2) {
      cancelAnimationFrame(anim);
      dragMode = null;
      dragInfo = null;
      const pts = [...activePointers.values()];
      const a = pts[0]!;
      const b = pts[1]!;
      const el = e.currentTarget as SVGSVGElement;
      const r = (el.closest(".plan-wrap") ?? el).getBoundingClientRect();
      gesture = {
        kind: "pinch",
        dist: Math.hypot(b.x - a.x, b.y - a.y) || 1,
        zoom0: zoom,
        panX0: panX,
        panY0: panY,
        cx: (a.x + b.x) / 2 - r.left,
        cy: (a.y + b.y) / 2 - r.top,
      };
      return;
    }
    if (activePointers.size > 2) return;
    const pt = toImg(e);
    if (!pt) return;
    if (step === 5) {
      cancelAnimationFrame(anim);
      const svg = e.currentTarget as SVGSVGElement;
      const rr = svg.getBoundingClientRect();
      const hitR = ((gridRaster?.width ?? 1640) / Math.max(1, rr.width)) * 30;
      const vp = vpts;
      const base = project.view;
      if (vp && base && !vdrag) {
        const fp = mToPx(vp.from);
        const tp = mToPx(vp.to);
        const dF = Math.hypot(pt.x - fp.x, pt.y - fp.y);
        const dT = Math.hypot(pt.x - tp.x, pt.y - tp.y);
        if (dF <= hitR || dT <= hitR) {
          if (dF <= hitR && dF <= dT) {
            dragMode = "vfrom";
            vdrag = { ...base, from: vp.from, to: vp.to, fromObjId: undefined };
          } else {
            dragMode = "vto";
            vdrag = { ...base, from: vp.from, to: vp.to, toObjId: undefined };
          }
          capture(e);
          e.preventDefault();
          return;
        }
      }
      gesture = { kind: "pan", x0: e.clientX, y0: e.clientY, panX0: panX, panY0: panY, moved: false };
      return;
    }
    if (step === 4) {
      cancelAnimationFrame(anim);
      const hit = hitObject(pt.x, pt.y) ?? hitShape(pt.x, pt.y);
      if (!hit) pend4 = null;
      sel4 = hit ? [hit.id] : [];
      if (hit) void focusSel4(hit);
      return;
    }
    if (step === 3 && tool === "box") {
      box3 = { x0: pt.x, y0: pt.y, x1: pt.x, y1: pt.y };
      selectedId = null;
      capture(e);
      e.preventDefault();
      return;
    }
    if (tool === "contour" || tool === "path") {
      draft = [...draft, pt];
      selectedId = null;
      return;
    }
    const hit = hitObject(pt.x, pt.y);
    if (hit) {
      selectedId = hit.id;
      remember();
      dragMode = "plant";
      capture(e);
      e.preventDefault();
      return;
    }
    if (tool === "select") {
      cancelAnimationFrame(anim);
      const sel = selected;
      if (sel && (sel.kind === "contour" || sel.kind === "path") && sel.polygonPx) {
        const pts = sel.kind === "contour" ? sel.polygonPx : (sel.linePx ?? []);
        const tol = Math.max(22, (gridRaster?.width ?? 1640) * 0.016);
        for (let i = 0; i < pts.length; i++) {
          const q = pts[i]!;
          if (Math.hypot(q.x - pt.x, q.y - pt.y) <= tol) {
            dragMode = "vertex";
            dragVertex = i;
            remember();
            capture(e);
            e.preventDefault();
            return;
          }
        }
      }
      const shape = hitShape(pt.x, pt.y);
      if (shape && shape.polygonPx) {
        selectedId = shape.id;
        dragMode = "shape";
        dragInfo = {
          start: pt,
          polygonPx: shape.polygonPx.map((q) => ({ ...q })),
          linePx: shape.linePx?.map((q) => ({ ...q })),
          cx: shape.cxPx,
          cy: shape.cyPx,
        };
        remember();
        capture(e);
        e.preventDefault();
        return;
      }
      selectedId = shape ? shape.id : null;
      // касание пустого места: одним пальцем двигаем план
      gesture = { kind: "pan", x0: e.clientX, y0: e.clientY, panX0: panX, panY0: panY, moved: false };
      return;
    }
    if (tool === "circle" && mpp > 0) {
      remember();
      const g = origin;
      const o: PlanObject = {
        id: crypto.randomUUID(),
        kind: "plant",
        cxPx: pt.x,
        cyPx: pt.y,
        diameterPx: 1.2 / mpp,
        cxM: (pt.x - g.x) * mpp,
        cyM: (pt.y - g.y) * mpp,
        diameterM: 1.2,
        manual: true,
        confidence: 1,
      };
      await saveCurrent({ objects: [...objects, o] });
      selectedId = o.id;
      toast("Круг добавлен");
    }
  }

  /** UX-4: лупа над пальцем при перетаскивании точки */
  function showLoupe(e: PointerEvent, px: number, py: number) {
    if (!gridRaster) return;
    const el = e.currentTarget as SVGSVGElement;
    const r = el.getBoundingClientRect();
    if (!(r.width > 0)) return;
    const z = (r.width / gridRaster.width) * 2.4;
    loupe = { cx: e.clientX, cy: e.clientY, px, py, z };
  }

  function onPlanPointerMove(e: PointerEvent) {
    if (activePointers.has(e.pointerId)) activePointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesture?.kind === "pinch") {
      if (activePointers.size < 2) return;
      const pts = [...activePointers.values()];
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const el = e.currentTarget as SVGSVGElement;
      const r = (el.closest(".plan-wrap") ?? el).getBoundingClientRect();
      const next = Math.min(6, Math.max(0.7, gesture.zoom0 * (dist / gesture.dist)));
      const k = next / gesture.zoom0;
      const mx = (a.x + b.x) / 2 - r.left - gesture.cx;
      const my = (a.y + b.y) / 2 - r.top - gesture.cy;
      panX = gesture.cx - (gesture.cx - gesture.panX0) * k + mx;
      panY = gesture.cy - (gesture.cy - gesture.panY0) * k + my;
      zoom = next;
      return;
    }
    if (gesture?.kind === "pan") {
      const dx = e.clientX - gesture.x0;
      const dy = e.clientY - gesture.y0;
      if (Math.abs(dx) + Math.abs(dy) > 8) gesture.moved = true;
      if (gesture.moved) {
        panX = gesture.panX0 + dx;
        panY = gesture.panY0 + dy;
      }
      return;
    }
    if (box3) {
      const pt = toImg(e);
      if (pt) box3 = { ...box3, x1: pt.x, y1: pt.y };
      return;
    }
    if ((dragMode === "vfrom" || dragMode === "vto") && vdrag) {
      const pt = toImg(e);
      if (!pt) return;
      const m = { x: (pt.x - origin.x) * mpp, y: (pt.y - origin.y) * mpp };
      vdrag =
        dragMode === "vfrom"
          ? { ...vdrag, from: m, fromObjId: undefined }
          : { ...vdrag, to: m, toObjId: undefined };
      showLoupe(e, pt.x, pt.y);
      return;
    }
    if (!dragMode || !selectedId || !project) return;
    const pt = toImg(e);
    if (!pt) return;
    const g = origin;
    const cur = objects.find((o) => o.id === selectedId);
    if (!cur) return;
    if (dragMode === "plant") {
      project.objects = objects.map((o) =>
        o.id === cur.id
          ? {
              ...cur,
              cxPx: pt.x,
              cyPx: pt.y,
              cxM: (pt.x - g.x) * mpp,
              cyM: (pt.y - g.y) * mpp,
              manual: true,
            }
          : o,
      );
      showLoupe(e, pt.x, pt.y);
      return;
    }
    if (dragMode === "shape" && dragInfo) {
      const dx = pt.x - dragInfo.start.x;
      const dy = pt.y - dragInfo.start.y;
      const poly = dragInfo.polygonPx.map((q) => ({ x: q.x + dx, y: q.y + dy }));
      const line = dragInfo.linePx?.map((q) => ({ x: q.x + dx, y: q.y + dy }));
      const cx = dragInfo.cx + dx;
      const cy = dragInfo.cy + dy;
      project.objects = objects.map((o) =>
        o.id === cur.id
          ? {
              ...cur,
              cxPx: cx,
              cyPx: cy,
              cxM: (cx - g.x) * mpp,
              cyM: (cy - g.y) * mpp,
              polygonPx: poly,
              polygonM: poly.map((q) => ({ x: (q.x - g.x) * mpp, y: (q.y - g.y) * mpp })),
              linePx: line,
              manual: true,
            }
          : o,
      );
      showLoupe(e, pt.x, pt.y);
      return;
    }
    if (dragMode === "vertex" && dragVertex >= 0) {
      if (cur.kind === "contour" && cur.polygonPx) {
        const poly = cur.polygonPx.map((q, i) => (i === dragVertex ? pt : q));
        let sx = 0;
        let sy = 0;
        for (const q of poly) {
          sx += q.x;
          sy += q.y;
        }
        const cx = sx / poly.length;
        const cy = sy / poly.length;
        project.objects = objects.map((o) =>
          o.id === cur.id
            ? {
                ...cur,
                cxPx: cx,
                cyPx: cy,
                cxM: (cx - g.x) * mpp,
                cyM: (cy - g.y) * mpp,
                polygonPx: poly,
                polygonM: poly.map((q) => ({ x: (q.x - g.x) * mpp, y: (q.y - g.y) * mpp })),
                areaM2: polyArea(poly) * mpp * mpp,
                manual: true,
              }
            : o,
        );
      } else if (cur.kind === "path" && cur.linePx) {
        const line = cur.linePx.map((q, i) => (i === dragVertex ? pt : q));
        const wPx = cur.widthPx ?? 0.8 / Math.max(0.0001, mpp);
        const poly = ribbon(line, wPx);
        let len = 0;
        for (let i = 1; i < line.length; i++) {
          len += Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y);
        }
        let sx = 0;
        let sy = 0;
        for (const q of line) {
          sx += q.x;
          sy += q.y;
        }
        const cx = sx / line.length;
        const cy = sy / line.length;
        project.objects = objects.map((o) =>
          o.id === cur.id
            ? {
                ...cur,
                cxPx: cx,
                cyPx: cy,
                cxM: (cx - g.x) * mpp,
                cyM: (cy - g.y) * mpp,
                polygonPx: poly,
                polygonM: poly.map((q) => ({ x: (q.x - g.x) * mpp, y: (q.y - g.y) * mpp })),
                linePx: line,
                lineM: line.map((q) => ({ x: (q.x - g.x) * mpp, y: (q.y - g.y) * mpp })),
                areaM2: len * mpp * (cur.widthM ?? wPx * mpp),
                manual: true,
              }
            : o,
        );
      }
    }
  }

  async function onPlanPointerUp(e: PointerEvent) {
    loupe = null;
    activePointers.delete(e.pointerId);
    try {
      (e.currentTarget as SVGSVGElement).releasePointerCapture(e.pointerId);
    } catch {
      /* уже отпущено */
    }
    if (box3) {
      const r = box3;
      box3 = null;
      const x0 = Math.min(r.x0, r.x1);
      const x1 = Math.max(r.x0, r.x1);
      const y0 = Math.min(r.y0, r.y1);
      const y1 = Math.max(r.y0, r.y1);
      if (x1 - x0 > 8 && y1 - y0 > 8) {
        const ids = objects
          .filter((o) => o.cxPx >= x0 && o.cxPx <= x1 && o.cyPx >= y0 && o.cyPx <= y1)
          .map((o) => o.id);
        sel3Ids = ids;
        selectedId = ids.length === 1 ? ids[0]! : null;
        if (!ids.length) toast("В рамке никого нет");
        else if (ids.length > 1) toast(`В рамке: ${ids.length} — кнопки группы внизу`);
      }
      return;
    }
    if (gesture?.kind === "pinch") {
      if (activePointers.size < 2) gesture = null;
      dragMode = null;
      dragInfo = null;
      dragVertex = -1;
      return;
    }
    if (gesture?.kind === "pan") {
      const moved = gesture.moved;
      gesture = null;
      if (!moved) {
        if (step === 5) {
          const pt = toImg(e);
          if (pt) await pickAt(pt);
        } else {
          selectedId = null;
        }
      }
      return;
    }
    if (dragMode === "vfrom" || dragMode === "vto") {
      const v = vdrag;
      dragMode = null;
      vdrag = null;
      if (v) await saveCurrent({ view: v });
      return;
    }
    if (!dragMode) return;
    dragMode = null;
    dragInfo = null;
    dragVertex = -1;
    if (project?.objects) await saveCurrent({ objects: project.objects });
  }

  async function resizeSelected(factor: number) {
    if (!selected || !project) return;
    remember();
    const d = Math.max(0.2, selected.diameterM * factor);
    const dPx = d / Math.max(0.0001, mpp);
    await saveCurrent({
      objects: objects.map((o) =>
        o.id === selected.id ? { ...o, diameterPx: dPx, diameterM: d, manual: true } : o,
      ),
    });
  }

  async function resizeWidth(factor: number) {
    if (!selected || !project || !selected.linePx) return;
    remember();
    const g = origin;
    const wM = Math.max(0.2, (selected.widthM ?? 0.8) * factor);
    const wPx = wM / mpp;
    const poly = ribbon(selected.linePx, wPx);
    let len = 0;
    for (let i = 1; i < selected.linePx.length; i++) {
      len += Math.hypot(
        selected.linePx[i]!.x - selected.linePx[i - 1]!.x,
        selected.linePx[i]!.y - selected.linePx[i - 1]!.y,
      );
    }
    await saveCurrent({
      objects: objects.map((o) =>
        o.id === selected.id
          ? {
              ...o,
              widthPx: wPx,
              widthM: wM,
              polygonPx: poly,
              polygonM: poly.map((pt) => ({ x: (pt.x - g.x) * mpp, y: (pt.y - g.y) * mpp })),
              areaM2: len * mpp * wM,
              manual: true,
            }
          : o,
      ),
    });
  }

  async function finishDraft() {
    if (!project || draft.length < 2 || mpp <= 0) return;
    const g = origin;
    if (tool === "contour") {
      if (draft.length < 3) {
        toast("Контуру нужно хотя бы 3 точки");
        return;
      }
      remember();
      const poly = [...draft];
      let sx = 0;
      let sy = 0;
      for (const q of poly) {
        sx += q.x;
        sy += q.y;
      }
      const cx = sx / poly.length;
      const cy = sy / poly.length;
      const o: PlanObject = {
        id: crypto.randomUUID(),
        kind: "contour",
        cxPx: cx,
        cyPx: cy,
        diameterPx: 0,
        cxM: (cx - g.x) * mpp,
        cyM: (cy - g.y) * mpp,
        diameterM: 0,
        polygonPx: poly,
        polygonM: poly.map((pt) => ({ x: (pt.x - g.x) * mpp, y: (pt.y - g.y) * mpp })),
        areaM2: polyArea(poly) * mpp * mpp,
        manual: true,
        confidence: 1,
      };
      await saveCurrent({ objects: [...objects, o] });
      selectedId = o.id;
      draft = [];
      toast("Контур добавлен");
      return;
    }
    // дорожка: точки + ширина 0,8 м
    remember();
    const widthM = 0.8;
    const widthPx = widthM / mpp;
    const line = [...draft];
    const poly = ribbon(line, widthPx);
    let len = 0;
    for (let i = 1; i < line.length; i++) {
      len += Math.hypot(line[i]!.x - line[i - 1]!.x, line[i]!.y - line[i - 1]!.y);
    }
    let sx = 0;
    let sy = 0;
    for (const q of line) {
      sx += q.x;
      sy += q.y;
    }
    const cx = sx / line.length;
    const cy = sy / line.length;
    const o: PlanObject = {
      id: crypto.randomUUID(),
      kind: "path",
      cxPx: cx,
      cyPx: cy,
      diameterPx: 0,
      cxM: (cx - g.x) * mpp,
      cyM: (cy - g.y) * mpp,
      diameterM: 0,
      polygonPx: poly,
      polygonM: poly.map((pt) => ({ x: (pt.x - g.x) * mpp, y: (pt.y - g.y) * mpp })),
      linePx: line,
      lineM: line.map((pt) => ({ x: (pt.x - g.x) * mpp, y: (pt.y - g.y) * mpp })),
      widthPx,
      widthM,
      areaM2: len * mpp * widthM,
      manual: true,
      confidence: 1,
    };
    await saveCurrent({ objects: [...objects, o] });
    selectedId = o.id;
    draft = [];
    toast("Дорожка добавлена");
  }

  async function deleteSelected() {
    if (!selected) return;
    remember();
    await saveCurrent({ objects: objects.filter((o) => o.id !== selected.id) });
    selectedId = null;
  }

  async function unlinkSelected() {
    if (!selected || !project || selected.kind !== "plant" || !selected.innerDiameterPx) return;
    remember();
    const inner: PlanObject = {
      ...selected,
      id: crypto.randomUUID(),
      diameterPx: selected.innerDiameterPx,
      diameterM: selected.innerDiameterM ?? selected.diameterM,
      innerDiameterPx: undefined,
      innerDiameterM: undefined,
      manual: true,
      confidence: 1,
    };
    const outer: PlanObject = {
      ...selected,
      innerDiameterPx: undefined,
      innerDiameterM: undefined,
      manual: true,
    };
    await saveCurrent({ objects: [...objects.map((o) => (o.id === selected.id ? outer : o)), inner] });
    toast("Связь разорвана: два растения");
  }

  async function linkNearest() {
    if (!selected || !project || selected.kind !== "plant") return;
    const s = selected;
    let best: PlanObject | null = null;
    let bd = Infinity;
    for (const o of objects) {
      if (o.id === s.id || o.kind !== "plant") continue;
      const d = Math.hypot(o.cxPx - s.cxPx, o.cyPx - s.cyPx);
      if (d <= Math.max(s.diameterPx, o.diameterPx) * 0.45 && d < bd) {
        bd = d;
        best = o;
      }
    }
    if (!best) {
      toast("Рядом нет подходящего кольца");
      return;
    }
    remember();
    const big = s.diameterPx >= best.diameterPx ? s : best;
    const small = big.id === s.id ? best : s;
    const merged: PlanObject = {
      ...big,
      innerDiameterPx: small.diameterPx,
      innerDiameterM: small.diameterM,
      manual: true,
      confidence: 1,
    };
    await saveCurrent({
      objects: objects.filter((o) => o.id !== small.id).map((o) => (o.id === big.id ? merged : o)),
    });
    selectedId = big.id;
    toast("Связано: одно растение с двумя возрастами");
  }

  function setTool(next: "select" | "box" | "circle" | "contour" | "path") {
    tool = next;
    draft = [];
  }

  function remember() {
    history = [...history.slice(-29), JSON.parse(JSON.stringify(objects)) as PlanObject[]];
  }

  function boxPx(o: PlanObject): { x: number; y: number; w: number; h: number } {
    const poly = o.polygonPx;
    if (poly && poly.length) {
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const q of poly) {
        if (q.x < minX) minX = q.x;
        if (q.x > maxX) maxX = q.x;
        if (q.y < minY) minY = q.y;
        if (q.y > maxY) maxY = q.y;
      }
      const pad = Math.max(4, (maxX - minX + (maxY - minY)) * 0.01);
      return { x: minX - pad, y: minY - pad, w: maxX - minX + 2 * pad, h: maxY - minY + 2 * pad };
    }
    const r = o.diameterPx / 2;
    const pad = Math.max(4, o.diameterPx * 0.05);
    return { x: o.cxPx - r - pad, y: o.cyPx - r - pad, w: o.diameterPx + 2 * pad, h: o.diameterPx + 2 * pad };
  }

  function animateView(z1: number, x1: number, y1: number) {
    cancelAnimationFrame(anim);
    const z0 = zoom;
    const x0 = panX;
    const y0 = panY;
    const t0 = performance.now();
    const dur = 320;
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / dur);
      const e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      zoom = z0 + (z1 - z0) * e;
      panX = x0 + (x1 - x0) * e;
      panY = y0 + (y1 - y0) * e;
      if (k < 1) anim = requestAnimationFrame(step);
    };
    anim = requestAnimationFrame(step);
  }

  function focusOn(o: PlanObject, bottomLimit?: number, opts?: { frac?: number; maxZoom?: number; spanM?: number }) {
    const wrap = document.querySelector(".plan-wrap") as HTMLElement | null;
    if (!wrap || !gridRaster) return;
    const rect = wrap.getBoundingClientRect();
    const w = wrap.clientWidth;
    const h = wrap.clientHeight;
    if (!w || !h) return;
    const sc = Math.min(w / gridRaster.width, h / gridRaster.height);
    const b = boxPx(o);
    const bx = (b.x + b.w / 2) * sc;
    const by = (b.y + b.h / 2) * sc;
    // масштаб: доля меньшей стороны видимой части или фиксированный обзор в метрах
    const visW = Math.min(w, window.innerWidth - 24);
    const visH = Math.min(h, (bottomLimit ?? window.innerHeight - 84) - rect.top);
    const maxZ = opts?.maxZoom ?? 10;
    const target = opts?.spanM
      ? Math.min(
          maxZ,
          Math.max(1, (Math.min(gridRaster.width, gridRaster.height) * mpp) / Math.max(opts.spanM, b.w * mpp * 3)),
        )
      : Math.min(maxZ, Math.max(1, (Math.min(visW, visH) * (opts?.frac ?? 0.45)) / Math.max(4, b.w * sc)));
    // куда в координатах .plan-wrap должен попасть объект: центр видимой части плана
    const vL = Math.max(rect.left, 0);
    const vR = Math.min(rect.right, window.innerWidth);
    const vT = Math.max(rect.top, 64);
    const vB = Math.min(rect.bottom, bottomLimit ?? window.innerHeight - 84);
    let cx = (vL + vR) / 2 - rect.left;
    let cy = (vT + vB) / 2 - rect.top;
    if (vB <= vT) {
      cx = w / 2;
      cy = h / 2;
    }
    cx = Math.min(w, Math.max(0, cx));
    cy = Math.min(h, Math.max(0, cy));
    animateView(target, cx - target * bx, cy - target * by);
  }

  async function focusReviewNow() {
    await tick();
    if (!reviewing) return;
    if (reviewIdx >= pending.length) {
      reviewing = false;
      toast("Все сомнительные проверены");
      return;
    }
    const o = pending[reviewIdx];
    if (!o) return;
    selectedId = null;
    focusOn(o);
  }

  async function waitForScroll() {
    const wrap = document.querySelector(".plan-wrap");
    if (!wrap) return;
    const r = wrap.getBoundingClientRect();
    if (r.top >= 0 && r.bottom <= window.innerHeight - 84) return;
    wrap.scrollIntoView({ block: "center" });
    let last = window.scrollY;
    let stable = 0;
    for (let i = 0; i < 45; i++) {
      await new Promise((r) => setTimeout(r, 40));
      const y = window.scrollY;
      stable = Math.abs(y - last) < 0.5 ? stable + 1 : 0;
      last = y;
      if (stable >= 3) return;
    }
  }

  async function startReview() {
    if (!reviewObj) return;
    reviewing = true;
    reviewIdx = Math.min(reviewIdx, pending.length - 1);
    selectedId = null;
    await tick();
    await waitForScroll();
    await focusReviewNow();
  }

  async function skipReview() {
    reviewIdx = reviewIdx + 1;
    await focusReviewNow();
  }

  async function confirmObject(id: string) {
    remember();
    await saveCurrent({
      objects: objects.map((o) => (o.id === id ? { ...o, confidence: 1, manual: true } : o)),
    });
    if (reviewing) await focusReviewNow();
  }

  async function deleteObject(id: string) {
    remember();
    await saveCurrent({ objects: objects.filter((o) => o.id !== id) });
    if (reviewing) await focusReviewNow();
  }

  async function undoObjects() {
    const prev = history[history.length - 1];
    if (!prev) return;
    history = history.slice(0, -1);
    await saveCurrent({ objects: prev });
  }

  const canNext = $derived.by(() => {
    if (!project) return false;
    if (step === 1) return Boolean(plants);
    if (step === 2) return Boolean(project.grid || project.scale);
    if (step === 3) return Boolean(project.objects && project.objects.length > 0);
    if (step === 4) return Boolean(project.objects && project.objects.length > 0);
    if (step === 5 || step === 6) return Boolean(project.view);
    return true;
  });
</script>

<div class={step >= 2 && step <= 6 ? "screen wide" : "screen"}>
  {#if storage.full}
    <div class="card notice warn storage-full" role="alert">
      <span>
        Хранилище устройства заполнено — последние изменения не сохранены. Сохрани копию .zip и удали
        старые планы или лишние снимки.
      </span>
      <button class="btn small" onclick={dismissStorageFull}>Понятно</button>
    </div>
  {/if}
  <header class="head">
    <button class="icon-btn" aria-label="К планам" title="К списку планов" onclick={() => go("#/")}
      >⌂</button
    >
    <button class="icon-btn" aria-label="Назад" onclick={back}>‹</button>
    <div class="titles">
      <span class="muted">Шаг {step} из 7</span>
      <h1>{titles[step] ?? ""}</h1>
    </div>
    <button
      class="icon-btn"
      aria-label="Инструкция"
      onclick={() => openHelp(step === 3 ? (tooManyRings ? 1 : smallRings ? 2 : null) : null)}
      >?</button
    >
    <button
      class="icon-btn"
      onclick={next}
      disabled={!canNext}
      aria-label={step === 7 ? "Готово" : "Дальше"}
      title={step === 7 ? "Готово" : "Дальше"}
    >
      {step === 7 ? "✓" : "→"}
    </button>
  </header>

  <div class="progress">
    {#each Array(7) as _, i}
      {#if project && i + 1 <= step && i + 1 !== step}
        <button
          class={i < step ? "seg on" : "seg"}
          aria-label={`Перейти на шаг ${i + 1}`}
          onclick={() => go(`#/plan/${id}/step/${i + 1}`)}
        ></button>
      {:else}
        <span class={i < step ? "on" : ""}></span>
      {/if}
    {/each}
  </div>

  {#if !project}
    <p class="muted">План не найден.</p>
  {:else if step === 1}
    <p class="lead">{project.name}</p>
    <p class="muted">
      Достаточно одного снимка: тогда растения, здания, пруды и дорожки ищутся на нём. Можно сделать
      два снимка с одного места — растения, затем здания и дорожки.
    </p>

    <label class="card slot">
      <span class="slot-title">Растения</span>
      <span class="muted">Скриншот Procreate с сеткой, только контуры растений</span>
      {#if plants}
        <img src={plants.dataUrl} alt="Снимок растений" />
        {#if !hasObjects}
          <button class="btn small crop-btn" onclick={() => (cropKind = "plants")}>Обрезать панели</button>
        {/if}
        <span class="change">Заменить снимок</span>
      {:else}
        <span class="add">＋ Добавить снимок</span>
      {/if}
      <input type="file" accept="image/png,image/jpeg" onchange={(e) => pick(e, "plants")} disabled={busy} />
    </label>

    <label class="card slot">
      <span class="slot-title">Здания и дорожки <em>можно пропустить</em></span>
      <span class="muted">Не сдвигая холст, включите здания и дорожки и снимите ещё раз</span>
      {#if other}
        <img src={other.dataUrl} alt="Снимок зданий и дорожек" />
        {#if !hasObjects}
          <button class="btn small crop-btn" onclick={() => (cropKind = "other")}>Обрезать панели</button>
        {/if}
        <span class="change">Заменить снимок</span>
      {:else}
        <span class="add">＋ Добавить снимок</span>
      {/if}
      <input type="file" accept="image/png,image/jpeg" onchange={(e) => pick(e, "other")} disabled={busy} />
    </label>

    <div class="row s1-copy">
      <span class="muted small">Копия плана — файл .zip, откроется на другом устройстве.</span>
      <button class="btn small" onclick={exportCopy}>Сохранить .zip</button>
    </div>

    {#if hasObjects && !pendingNew}
      <div class="card">
        <strong>Новый рисунок того же участка</strong>
        <p class="muted">
          Пришли новый скриншот в другом приближении или со сдвигом. Старые объекты узнаются по
          месту и размеру — названия, типы и высоты сохранятся.
        </p>
        <label class="btn small">
          Загрузить новый рисунок
          <input
            type="file"
            accept="image/png,image/jpeg"
            onchange={newDrawingPick}
            disabled={newBusy}
            hidden
          />
        </label>
      </div>
    {/if}

    {#if pendingNew}
      <div class="card align-card">
        <strong>Покажи один общий объект</strong>
        <p class="muted">
          Совместить по объектам не удалось. Коснись знакомого объекта на старом плане, затем того
          же места на новом снимке.
        </p>
        <div class="align-grid">
          <div class="align-cell">
            <span class="muted small">Старый план</span>
            <button type="button" class="align-pick" aria-label="Отметить объект на старом плане" onclick={pendingOldTap}>
              <img src={pendingNew.oldRaster.dataUrl} alt="Старый рисунок" />
              {#each objects as o (o.id)}
                {#if o.kind === "plant" && o.id === pendingNew.chosenOldId}
                  <span
                    class="align-dot"
                    style={alignDotStyle({ x: o.cxPx, y: o.cyPx }, pendingNew.oldRaster)}
                  ></span>
                {/if}
              {/each}
            </button>
          </div>
          <div class="align-cell">
            <span class="muted small">Новый рисунок</span>
            <button type="button" class="align-pick" aria-label="Отметить то же место на новом снимке" onclick={pendingNewTap}>
              <img src={pendingNew.raster.dataUrl} alt="Новый рисунок" />
            </button>
          </div>
        </div>
        <p class="muted small">
          {pendingNew.stage === "old"
            ? "1 · Коснись знакомого объекта на старом плане."
            : "2 · Теперь то же место на новом снимке."}
        </p>
        <button class="btn small" onclick={() => (pendingNew = null)}>Отменить</button>
      </div>
    {/if}

    {#if showAlignCard && plants && other}
      <div class="card align-card">
        <strong>Совместить снимки</strong>
        <p class="muted">
          Снимки сняты с разным приближением или положением холста. Коснитесь на обоих одну и ту же
          точку плана — например, угол клетки. Точку можно вести пальцем, а затем нажать «Совместить».
        </p>
        <div class="align-grid">
          <div class="align-cell">
            <span class="muted small">Снимок растений</span>
            <button
              type="button"
              class="align-pick"
              aria-label="Отметить точку на снимке растений"
              onpointerdown={(e) => alignPointerDown(e, "plants")}
              onpointermove={(e) => alignPointerMove(e, "plants")}
              onpointerup={(e) => alignPointerUp(e, "plants")}
              onpointercancel={(e) => alignPointerUp(e, "plants")}
            >
              <img src={plants.dataUrl} alt="Снимок растений" draggable="false" />
              {#if alignP1}
                <span class={alignDrag?.which === "plants" ? "align-dot fine" : "align-dot"} style={alignDotStyle(alignP1, plants)}></span>
              {/if}
            </button>
          </div>
          <div class="align-cell">
            <span class="muted small">Здания и дорожки</span>
            <button
              type="button"
              class="align-pick"
              aria-label="Отметить ту же точку на снимке зданий и дорожек"
              onpointerdown={(e) => alignPointerDown(e, "other")}
              onpointermove={(e) => alignPointerMove(e, "other")}
              onpointerup={(e) => alignPointerUp(e, "other")}
              onpointercancel={(e) => alignPointerUp(e, "other")}
            >
              <img src={other.dataUrl} alt="Снимок зданий и дорожек" draggable="false" />
              {#if alignP2}
                <span class={alignDrag?.which === "other" ? "align-dot fine" : "align-dot"} style={alignDotStyle(alignP2, other)}></span>
              {/if}
            </button>
          </div>
        </div>
        <p class="muted small">
          {alignStage === "plants"
            ? "1 · Коснитесь точки на снимке растений."
            : alignStage === "other"
              ? "2 · Теперь та же точка на снимке зданий и дорожек."
              : ""}
        </p>
        <button
          class="btn primary block"
          disabled={!alignP1 || !alignP2}
          onclick={() => void finishAlign()}>Совместить снимки</button
        >
      </div>
      {#if alignDrag}
        <div class="align-loupe" style={alignLoupeStyle()} aria-hidden="true">
          <span class="align-loupe-x"></span>
          <span class="align-loupe-y"></span>
        </div>
      {/if}
    {/if}
    {#if project.align && plants && other && alignStage === "none"}
      <button class="btn small" onclick={redoAlign}>Совместить снимки заново</button>
    {/if}

    <details class="how card" open={helpFirstOpen} ontoggle={(e) => { if (!(e.currentTarget as HTMLDetailsElement).open) markHelpSeen(); }}>
      <summary>Как снять план в Procreate</summary>
      <ProcreateHelp focus={null} />
    </details>
  {:else if step === 2}
    <p class="lead">{project.name}</p>

    <div class="split">
    {#if gridBusy && !grid && !project.scale}
      <div class="card notice">Ищу сетку на снимке…</div>
    {:else if gridRaster}
      {#if grid}
        <div class="card status">Сетка найдена: шаг {grid.cellPx.toFixed(0)} px · {project.cellMeters} м в клетке</div>
      {:else if project.scale}
        <div class="card status">
          Масштаб по двум точкам: {String(project.scale.distM).replace(".", ",")} м =
          {Math.hypot(project.scale.bx - project.scale.ax, project.scale.by - project.scale.ay).toFixed(0)} px
          · 1 м = {(1 / project.scale.mpp).toFixed(1)} px
        </div>
      {:else}
        <div class="card notice warn">
          {gridError || "Сетка не найдена."} Можно задать масштаб по двум точкам — ниже.
        </div>
      {/if}

      <div class="plan-wrap">
        <img src={gridRaster.dataUrl} alt="План" />
        {#if ghost2Style}
          <img
            class="align-ghost"
            src={other!.dataUrl}
            alt="Совмещённый снимок зданий и дорожек"
            style={ghost2Style}
          />
        {/if}
        <svg
          viewBox={`0 0 ${gridRaster.width} ${gridRaster.height}`}
          role="presentation"
          onclick={measureClick}
          class={measuring || scaleMode ? "measuring" : ""}
        >
          {#if grid}
            {#each grid.linesX as x}
              <line x1={x} y1="0" x2={x} y2={gridRaster.height} />
            {/each}
            {#each grid.linesY as y}
              <line x1="0" y1={y} x2={gridRaster.width} y2={y} />
            {/each}
          {/if}
          {#each measurePts as p}
            <circle cx={p.x} cy={p.y} r={10} class="pt" />
          {/each}
          {#if measurePts.length === 2}
            <line class="measure" x1={measurePts[0].x} y1={measurePts[0].y} x2={measurePts[1].x} y2={measurePts[1].y} />
          {/if}
          {#if scaleMode}
            {#each scalePts as p}
              <circle cx={p.x} cy={p.y} r={10} class="pt" />
            {/each}
            {#if scalePts.length === 2}
              <line class="measure" x1={scalePts[0].x} y1={scalePts[0].y} x2={scalePts[1].x} y2={scalePts[1].y} />
            {/if}
          {/if}
        </svg>
      </div>

      {#if grid}
        <div class="card row">
          <span>Одна клетка</span>
          <div class="stepper">
            <button aria-label="Меньше" onclick={() => cellBy(-0.5)}>−</button>
            <strong>{project.cellMeters} м</strong>
            <button aria-label="Больше" onclick={() => cellBy(0.5)}>+</button>
          </div>
        </div>
      {/if}

      <div class="card row">
        <span>Север на плане</span>
        <div class="north">
          <span class="arrow" style={`transform: rotate(${project.northDeg}deg)`}>↑</span>
          <input
            type="range"
            min="-180"
            max="180"
            step="15"
            value={project.northDeg}
            oninput={setNorth}
            aria-label="Поворот севера"
          />
        </div>
      </div>

      {#if grid}
        <button
          class="btn block measure-btn"
          onclick={() => {
            measuring = !measuring;
            measurePts = [];
          }}
        >
          {measuring ? "Закончить проверку" : "Проверить по известному расстоянию"}
        </button>
        {#if measuring}
          <div class="card notice">
            {#if measurePts.length === 0}
              Коснитесь двух точек, между которыми знаете расстояние.
            {:else if measuredMeters === null}
              Отметьте вторую точку.
            {:else}
              <strong>{measuredMeters.toFixed(2).replace(".", ",")} м</strong> между точками
            {/if}
          </div>
        {/if}
      {:else}
        <div class="card scale-card">
          <label class="row">
            <span>Известное расстояние, м</span>
            <input
              class="num"
              type="number"
              min="0.5"
              max="300"
              step="0.5"
              bind:value={scaleDistM}
              aria-label="Известное расстояние в метрах"
            />
          </label>
          <button
            class="btn block"
            onclick={() => {
              scaleMode = !scaleMode;
              scalePts = [];
            }}
          >
            {scaleMode ? "Отменить отметку" : project.scale ? "Отметить заново две точки" : "Отметить две точки"}
          </button>
          {#if scaleMode}
            <p class="muted">
              {scalePts.length === 0 ? "Коснитесь первой точки на плане." : "Коснитесь второй точки."}
            </p>
          {/if}
        </div>
      {/if}
    {:else}
      <div class="card notice">Нет снимка растений — вернитесь на шаг 1.</div>
    {/if}
    </div>
  {:else if step === 3}
    {#if ringsBusy}
      <div class="card notice">Ищу растения на снимке…</div>
    {:else if ringsError}
      <div class="card notice warn">{ringsError}</div>
    {:else if project.objects && gridRaster}
      <div class="split">
      <div class="stat-line">{project.name} · {shortSummary}</div>

      {#if misaligned}
        <div class="card notice warn">
          Снимки сняты с разным приближением или сдвигом и не совмещены — здания и дорожки могут
          оказаться не на месте. <button class="btn small" onclick={() => go(`#/plan/${id}/step/1`)}
            >Совместить на шаге 1</button
          >
        </div>
      {/if}

      {#if project.lastImport}
        <div class="card import-card">
          <div class="row">
            <strong>Новый рисунок</strong>
            <button class="btn small" onclick={cancelNewDrawing}>Отменить загрузку</button>
          </div>
          <p class="muted">
            Узнано старых: <strong>{project.lastImport.recognized}</strong> · новых:
            <strong>{project.lastImport.fresh}</strong>
            {#if project.lastImport.missingIds.length}
              · нет на рисунке: <strong>{project.lastImport.missingIds.length}</strong>
            {/if}
            {#if project.lastImport.diffIds.length}
              · другое кольцо: <strong>{project.lastImport.diffIds.length}</strong>
            {/if}
          </p>
          {#if missingObjs.length}
            <p class="muted small">
              Эти объекты не найдены на новом рисунке. Оставить или убрать — решаешь ты; то, что не
              попало в кадр, не считается исчезнувшим.
            </p>
            <ul class="missing-list">
              {#each missingObjs as m (m.id)}
                <li>
                  <span>{objLabel(m.o, m.num - 1)}</span>
                  <button class="btn small" onclick={() => resolveMissing(m.id, false)}>Оставить</button>
                  <button class="btn small danger" onclick={() => resolveMissing(m.id, true)}>Убрать</button>
                </li>
              {/each}
            </ul>
          {/if}
          <div class="row">
            <span class="muted small">Проверка ниже идёт только по новым объектам.</span>
            <button class="btn small" onclick={closeImportSummary}>Закрыть сводку</button>
          </div>
        </div>
      {/if}

      {#if tooManyRings}
        <details class="card how tip">
          <summary>Много лишних колец? Скройте слои с веточками</summary>
          <p class="muted">
            Похоже, в снимок попали слои с веточками или заливками — они дают лишние кольца. Скройте их в
            Procreate (снимите галочку у слоя), снимите заново и замените снимок на шаге 1.
          </p>
          <button class="btn small" onclick={() => openHelp(1)}>Показать пункт 2 с картинкой</button>
        </details>
      {/if}

      {#if smallRings}
        <details class="card how tip">
          <summary>Кольца мелкие? Снимайте мелкие цветы крупнее</summary>
          <p class="muted">
            Больше половины колец меньше 0,35 м — скорее всего, мелкие многолетники сняты издалека.
            Приблизь этот участок и сними заново, либо правь такие объекты вручную.
          </p>
          <button class="btn small" onclick={() => openHelp(2)}>Показать пункт 3 с картинкой</button>
        </details>
      {/if}

      <div class="review-slot">
        {#if reviewObj}
          <div class="card review">
            <div class="row">
              <strong>Проверьте {Math.min(reviewIdx + 1, pending.length)} из {pending.length}</strong>
              <span class="muted">№ {objects.indexOf(reviewObj) + 1} · {sizeLabel(reviewObj)}</span>
            </div>
            <div class="review-actions">
              {#if reviewing}
                <button class="btn" onclick={() => confirmObject(reviewObj.id)}>Верно</button>
                <button class="btn" onclick={skipReview}>Пропустить</button>
                <button class="btn danger" onclick={() => deleteObject(reviewObj.id)}>Удалить</button>
                <button class="btn" onclick={() => (reviewing = false)}>Пауза</button>
              {:else}
                <button class="btn" onclick={startReview}>Начать проверку</button>
                <button class="btn danger" onclick={() => deleteObject(reviewObj.id)}>Удалить</button>
              {/if}
            </div>
          </div>
        {:else}
          <div class="card status">Сомнительных не осталось — все объекты подтверждены.</div>
        {/if}
      </div>

      <div class="tools" role="toolbar" aria-label="Инструменты">
        <button class={tool === "select" ? "tool active" : "tool"} onclick={() => setTool("select")}>Выбрать</button>
        <button class={tool === "box" ? "tool active" : "tool"} onclick={() => setTool("box")}>Рамка</button>
        <button class={tool === "circle" ? "tool active" : "tool"} onclick={() => setTool("circle")}>＋ Круг</button>
        <button class={tool === "contour" ? "tool active" : "tool"} onclick={() => setTool("contour")}>Контур</button>
        <button class={tool === "path" ? "tool active" : "tool"} onclick={() => setTool("path")}>Дорожка</button>
        {#if tool === "select"}
          <span class="muted hint">Коснись объекта — откроются кнопки; пустое место — сдвиг, два пальца — масштаб</span>
        {:else if tool === "box"}
          <span class="muted hint">Проведи пальцем рамку — выберутся объекты внутри; дальше кнопки группы внизу</span>
        {:else if tool === "circle"}
          <span class="muted hint">Коснись плана — добавится круг 1,2 м</span>
        {:else if tool === "contour"}
          <span class="muted hint">Коснись плана в углах контура, затем «Готово»</span>
        {:else if tool === "path"}
          <span class="muted hint">Коснись плана по оси дорожки, затем «Готово»</span>
        {/if}
      </div>





      <div class="plan-wrap square" bind:clientWidth={wrapW}>
        <div class="canvas" style={canvasStyle()}>
        <img src={gridRaster.dataUrl} alt="План с распознанными растениями" />
        <svg
          viewBox={`0 0 ${gridRaster.width} ${gridRaster.height}`}
          role="presentation"
          class={dragMode || gesture ? "dragging" : ""}
          onpointerdown={onPlanPointerDown}
          onpointermove={onPlanPointerMove}
          onpointerup={onPlanPointerUp}
          onpointercancel={onPlanPointerUp}
        >
          {#each project.objects as o (o.id)}
            {#if o.kind === "plant"}
              <circle
                cx={o.cxPx}
                cy={o.cyPx}
                r={o.diameterPx / 2}
                class={sel3Ids.includes(o.id)
                  ? "obj sel"
                  : o.confidence < 0.6
                    ? "obj doubt"
                    : o.id === selectedId
                      ? "obj sel"
                      : "obj"}
              />
              {#if o.innerDiameterPx}
                <circle cx={o.cxPx} cy={o.cyPx} r={o.innerDiameterPx / 2} class="obj inner" />
              {/if}
            {:else if o.polygonPx}
              <polygon
                points={o.polygonPx.map((pt) => `${pt.x},${pt.y}`).join(" ")}
                class={`shape ${o.kind === "pond" ? "pond" : o.kind === "contour" ? "contour" : o.kind === "building" ? "building" : "path"}${o.id === selectedId || sel3Ids.includes(o.id) ? " sel" : ""}`}
              />
            {/if}
          {/each}
          {#each objects as o, i}
            <text
              x={o.cxPx}
              y={o.cyPx}
              dominant-baseline="central"
              text-anchor="middle"
              class="num-label"
              style={`font-size:${labelPx.toFixed(1)}px;stroke-width:${(labelPx * 0.24).toFixed(1)}px`}
              >{i + 1}{o.confidence < 0.6 ? "?" : ""}</text
            >
          {/each}
          {#if box3 && step === 3}
            <rect
              x={Math.min(box3.x0, box3.x1)}
              y={Math.min(box3.y0, box3.y1)}
              width={Math.abs(box3.x1 - box3.x0)}
              height={Math.abs(box3.y1 - box3.y0)}
              class="box-sel"
            />
          {/if}
          {#if reviewBox}
            <rect
              x={reviewBox.x}
              y={reviewBox.y}
              width={reviewBox.w}
              height={reviewBox.h}
              rx={5 / zoom}
              class="review-ring"
            />
          {/if}
          {#if selected && (selected.kind === "contour" || selected.kind === "path")}
            {#each (selected.kind === "contour" ? (selected.polygonPx ?? []) : (selected.linePx ?? [])) as q}
              <circle cx={q.x} cy={q.y} r={handleR} class="handle-pt" />
            {/each}
          {/if}
          {#if draft.length}
            <polyline points={draft.map((q) => `${q.x},${q.y}`).join(" ")} class="draft" />
            {#each draft as q}
              <circle cx={q.x} cy={q.y} r="9" class="draft-pt" />
            {/each}
          {/if}
        </svg>
        </div>
        <div class="plan-zoom" aria-label="Масштаб плана">
          <button class="zbtn" aria-label="Уменьшить план" onclick={() => zoomBy(0.8)}>−</button>
          <button class="zbtn" aria-label="Увеличить план" onclick={() => zoomBy(1.25)}>+</button>
          <button class="zbtn wide" onclick={resetView}>Весь план</button>
        </div>
        <span class="zlabel">{Math.round(zoom * 100)}%</span>
      </div>

      <div class="card notice">
        <span>Один палец по пустому месту — двигать план, два — увеличить. Оранжевый пунктир и «?» — сомнительные.</span>
        <div class="act">
          <button class="btn small" onclick={rescan} disabled={ringsBusy}>Распознать заново</button>
          {#if history.length}
            <button class="btn small" onclick={undoObjects}>Отменить</button>
          {/if}
        </div>
      </div>

      <details class="card how">
        <summary>Список объектов: {objects.length}</summary>
        <ol class="obj-list">
          {#each objects as o, i (o.id)}
            <li>
              <button class="obj-link" onclick={() => (selectedId = o.id)}>
                <span class="obj-num">{i + 1}{o.confidence < 0.6 ? "?" : ""}</span>
                <span
                  >{o.kind === "plant"
                    ? "Растение"
                    : o.kind === "pond"
                      ? "Пруд"
                      : o.kind === "path"
                        ? "Дорожка"
                        : o.kind === "building"
                          ? "Здание"
                          : "Контур"}</span
                >
                <span class="muted">{sizeLabel(o)}</span>
              </button>
            </li>
          {/each}
        </ol>
      </details>
      {#if draft.length}
        <div class="card sheet">
          <div class="row">
            <strong>{tool === "contour" ? "Контур" : "Дорожка"}</strong>
            <span class="muted">точек: {draft.length}</span>
          </div>
          <div class="review-actions">
            <button
              class="btn"
              onclick={finishDraft}
              disabled={tool === "contour" ? draft.length < 3 : draft.length < 2}
            >
              Готово
            </button>
            <button class="btn" onclick={() => (draft = draft.slice(0, -1))}>Убрать точку</button>
            <button class="btn" onclick={() => (draft = [])}>Сбросить</button>
          </div>
        </div>
      {/if}

      {#if selected}
        <div class="card sheet">
          <div class="row">
            <strong
              >№ {objects.indexOf(selected) + 1} ·
              {selected.kind === "plant"
                ? "Растение"
                : selected.kind === "pond"
                  ? "Пруд"
                  : selected.kind === "path"
                    ? "Дорожка"
                    : selected.kind === "building"
                      ? "Здание"
                      : "Контур"}</strong
            >
            <span class="muted">{sizeLabel(selected)}</span>
          </div>
          {#if selected.otherSizeM != null}
            <div class="warn-box">
              <span>
                На рисунке кольцо {fmt(selected.otherSizeM)} м — сохранён прежний размер {fmt(
                  selected.diameterM,
                )} м.
              </span>
              <button class="btn small" onclick={() => acceptOtherSize(selected)}>Принять новый размер</button>
            </div>
          {/if}
          <div class="review-actions">
            {#if selected.kind === "plant"}
              <button class="btn" onclick={() => resizeSelected(0.9)}>− Размер</button>
              <button class="btn" onclick={() => resizeSelected(1.1)}>＋ Размер</button>
              {#if selected.innerDiameterPx}
                <button class="btn" onclick={unlinkSelected}>Разорвать связь</button>
              {:else}
                <button class="btn" onclick={linkNearest}>Связать с ближайшим</button>
              {/if}
            {:else if selected.kind === "path" && selected.linePx}
              <button class="btn" onclick={() => resizeWidth(0.9)}>− Ширина</button>
              <button class="btn" onclick={() => resizeWidth(1.1)}>＋ Ширина</button>
            {/if}
            <button class="btn" onclick={selectSimilar3}>Похожие</button>
            <button class="btn danger" onclick={deleteSelected}>Удалить</button>
            <button class="btn" onclick={() => (selectedId = null)}>Готово</button>
          </div>
        </div>
      {/if}

      {#if sel3Ids.length > 1}
        <div class="card sheet s3-group">
          <div class="row">
            <strong>Выбрано: {sel3Ids.length}</strong>
            <button class="btn small" onclick={() => (sel3Ids = [])}>Снять</button>
          </div>
          <div class="review-actions">
            {#if sel3Objs.every((o) => o.kind === "plant")}
              <button class="btn" onclick={() => resizeSelected3(0.9)}>− Размер</button>
              <button class="btn" onclick={() => resizeSelected3(1.1)}>＋ Размер</button>
            {/if}
            <button class="btn danger" onclick={deleteSelected3}>Удалить выбранные</button>
          </div>
        </div>
      {/if}
      </div>

    {:else if !(mpp > 0)}
      <div class="card notice">Сначала найдите сетку или задайте масштаб на шаге 2.</div>
    {:else}
      <div class="card notice">Нет снимка растений.</div>
    {/if}
  {:else if step === 4}
    {#if project.objects && gridRaster && project.objects.length}
      <div class="stat-line">
        {project.name} ·
        {#if unconfirmed}
          <span class="stat-warn">высот не подтверждено: {unconfirmed}</span>
        {:else}
          все высоты подтверждены ✓
        {/if}
      </div>

      <div class="s4-grid">
        <div class="s4-plan">
          <div class="plan-wrap square" bind:clientWidth={wrapW}>
            <div class="canvas" style={canvasStyle()}>
              <img src={gridRaster.dataUrl} alt="План по типам" />
              <svg
                viewBox={`0 0 ${gridRaster.width} ${gridRaster.height}`}
                role="presentation"
                class={gesture ? "dragging" : ""}
                onpointerdown={onPlanPointerDown}
                onpointermove={onPlanPointerMove}
                onpointerup={onPlanPointerUp}
                onpointercancel={onPlanPointerUp}
              >
                {#each project.objects as o (o.id)}
                  {#if o.kind === "plant"}
                    <circle
                      cx={o.cxPx}
                      cy={o.cyPx}
                      r={o.diameterPx / 2}
                      class="t4 {sel4.includes(o.id) ? "sel" : ""}"
                      style={`--c:${typeInfo(typeOf(o)).color}`}
                    />
                    {#if o.innerDiameterPx}
                      <circle
                        cx={o.cxPx}
                        cy={o.cyPx}
                        r={o.innerDiameterPx / 2}
                        class="t4 inner"
                        style={`--c:${typeInfo(typeOf(o)).color}`}
                      />
                    {/if}
                  {:else if o.polygonPx}
                    <polygon
                      points={o.polygonPx.map((q) => `${q.x},${q.y}`).join(" ")}
                      class="t4 {sel4.includes(o.id) ? "sel" : ""}"
                      style={`--c:${typeInfo(typeOf(o)).color}`}
                    />
                  {/if}
                {/each}
                {#each objects as o, i (o.id)}
                  {#if sel4.includes(o.id)}
                    <text
                      x={o.cxPx}
                      y={o.cyPx}
                      dominant-baseline="central"
                      text-anchor="middle"
                      class="num-label"
                      style={`font-size:${labelPx.toFixed(1)}px;stroke-width:${(labelPx * 0.24).toFixed(1)}px`}
                      >{i + 1}</text
                    >
                  {/if}
                {/each}
              </svg>
            </div>
            <div class="plan-zoom" aria-label="Масштаб плана">
              <button class="zbtn" aria-label="Уменьшить план" onclick={() => zoomBy(0.8)}>−</button>
              <button class="zbtn" aria-label="Увеличить план" onclick={() => zoomBy(1.25)}>+</button>
              <button class="zbtn wide" onclick={resetView}>Весь план</button>
              {#if step === 4 && sel4First}
                <button class="zbtn wide" aria-label="К выбранному" onclick={focusSelected4}>⌖ К нему</button>
              {/if}
            </div>
            <span class="zlabel">{Math.round(zoom * 100)}%</span>
          </div>
          {#if !sel4First}
            <div class="s4-empty">
              <p class="s4-hint muted">Коснись объекта на плане — откроются тип и высота.</p>
              {#if objects.length}
                <button class="btn" onclick={continueReview}>
                  {unconfirmed ? `Продолжить: неподтверждённых ${unconfirmed}` : "Выбрать объект"}
                </button>
              {/if}
            </div>
          {/if}
        </div>

        <div class="s4-side">
          {#if sel4First}
            <div class="card review s4-panel">
              <div class="row">
                <strong
                  >{sel4Objs.length === 1 ? `№ ${objects.indexOf(sel4First) + 1}` : `Выбрано ${sel4Objs.length}`}
                  · {typeInfo(curType()).label}</strong
                >
                <span class="muted">{s4sizeText()}</span>
              </div>
              <label class="name-row">
                <span class="muted">Название</span>
                <input
                  type="text"
                  list="name-suggest"
                  placeholder={sel4Objs.length > 1
                    ? "поставится всем выбранным"
                    : "например, Смородина"}
                  bind:value={nameDraft}
                  onchange={commitName}
                />
              </label>
              <div class="type-chips" role="group" aria-label="Тип">
                {#each sel4Types as tt (tt.id)}
                  <button
                    class={curType() === tt.id ? "tool active" : "tool"}
                    onclick={() => setType(tt.id)}>{tt.label}</button
                  >
                {/each}
              </div>
              {#if drawings4.length > 1}
                <div class="draw-choice">
                  <span class="muted">Рисунок</span>
                  <div class="drawing-row" role="group" aria-label="Рисунок">
                    {#each drawings4 as d (d.id)}
                      <button
                        class={curDrawingId() === d.id ? "drawing-chip active" : "drawing-chip"}
                        aria-pressed={curDrawingId() === d.id}
                        onclick={() => setDrawing(d.id)}
                      >
                        <svg viewBox="0 0 100 100" aria-hidden="true">
                          {#if d.imageData}
                            <image
                              href={d.imageData}
                              x="0"
                              y="0"
                              width="100"
                              height="100"
                              preserveAspectRatio="none"
                            />
                          {:else}
                            {#if d.fill}
                              <path d={d.fill} fill="#ffffff" />
                            {/if}
                            {#each d.strokes as s}
                              <path
                                d={s}
                                fill="none"
                                stroke="#1f1f1f"
                                stroke-width="2.4"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                              />
                            {/each}
                          {/if}
                        </svg>
                        <span>{d.label}</span>
                      </button>
                    {/each}
                  </div>
                </div>
              {/if}
              <div class="h-row">
                <span class="muted"
                  >{sel4First.kind === "plant" && sel4First.innerDiameterPx
                    ? "Высота взрослого"
                    : "Высота"}</span
                >
                <div class="stepper">
                  <button class="zbtn" aria-label="Ниже" onclick={() => bumpHeight("adult", -0.1)}>−</button>
                  <span class="h-val"
                    >{fmtM(curHeight())} м{#if !curConf()} ?{/if}</span
                  >
                  <button class="zbtn" aria-label="Выше" onclick={() => bumpHeight("adult", 0.1)}>+</button>
                  <input
                    class="h-input"
                    type="text"
                    inputmode="decimal"
                    aria-label="Высота числом"
                    value={fmtM(curHeight())}
                    onchange={(e) => setHeightValue("adult", e.currentTarget.value)}
                  />
                </div>
              </div>
              {#if sel4First.kind === "plant" && sel4First.innerDiameterPx}
                <div class="h-row">
                  <span class="muted">Высота сейчас</span>
                  <div class="stepper">
                    <button class="zbtn" aria-label="Ниже" onclick={() => bumpHeight("now", -0.1)}>−</button>
                    <span class="h-val"
                      >{fmtM(curNow())} м{#if !curNowConf()} ?{/if}</span
                    >
                    <button class="zbtn" aria-label="Выше" onclick={() => bumpHeight("now", 0.1)}>+</button>
                    <input
                      class="h-input"
                      type="text"
                      inputmode="decimal"
                      aria-label="Высота сейчас числом"
                      value={fmtM(curNow())}
                      onchange={(e) => setHeightValue("now", e.currentTarget.value)}
                    />
                  </div>
                </div>
              {/if}
              <div class="review-actions">
                {#if !curConf()}
                  <button class="btn" onclick={confirmHeights}>Высота верна</button>
                {/if}
                <button class="btn" onclick={selectSimilar}>Выбрать похожие</button>
                <button class="btn" onclick={closeSel4}>Готово</button>
              </div>
            </div>
          {/if}

          <div class="card s4-table">
            <div class="row">
              <strong>Объекты: {objects.length}</strong>
              <span class="muted">нажмите, чтобы выбрать</span>
            </div>
            <ol class="obj-list">
              {#each objects as o, i (o.id)}
                <li>
                  <button
                    class={sel4.includes(o.id) ? "obj-link cur" : "obj-link"}
                    onclick={() => focusSel4(o)}
                  >
                    <span class="obj-num">{i + 1}</span>
                    <span>{o.name ?? typeInfo(typeOf(o)).label}</span>
                    <span class="muted">{heightText(o)}</span>
                  </button>
                </li>
              {/each}
            </ol>
          </div>
        </div>
      </div>

      <div class="legend">
        {#each OBJECT_TYPES as tt (tt.id)}
          {#if typeCounts[tt.id]}
            <span class="lg-item"
              ><i style={`background:${tt.color}`}></i>{tt.label} · {typeCounts[tt.id]}</span
            >
          {/if}
        {/each}
      </div>

      <datalist id="name-suggest">
        {#each nameList as n (n.name)}
          <option value={n.name}>{n.name} — {typeInfo(n.type).label}, {fmtM(n.heightM)} м{#if n.drawingId && lib7?.drawings[n.drawingId]}{`, ${lib7.drawings[n.drawingId].label}`}{/if}</option>
        {/each}
      </datalist>
    {:else}
      <div class="card notice">Сначала распознайте объекты на шаге 3.</div>
    {/if}
  {:else if step === 5}
    {#if project.objects && gridRaster && project.objects.length}
      <div class="stat-line">
        {project.name} · {viewCfg
          ? `глубина ${viewCfg.depthM} м · ${viewCfg.age === "now" ? "сейчас" : "взрослые"}`
          : "коснись объектов: 1 — откуда смотрим, 2 — куда"}
      </div>

      <div class="s5-grid">
        <div class="s5-plan">
          <div class="plan-wrap square" bind:clientWidth={wrapW}>
            <div class="canvas" style={canvasStyle()}>
              <img src={gridRaster.dataUrl} alt="План участка" />
              <svg
                viewBox={`0 0 ${gridRaster.width} ${gridRaster.height}`}
                role="presentation"
                class={gesture ? "dragging" : ""}
                onpointerdown={onPlanPointerDown}
                onpointermove={onPlanPointerMove}
                onpointerup={onPlanPointerUp}
                onpointercancel={onPlanPointerUp}
              >
                {#each project.objects as o (o.id)}
                  {#if o.kind === "plant"}
                    <circle
                      cx={o.cxPx}
                      cy={o.cyPx}
                      r={o.diameterPx / 2}
                      class="t5"
                      style={`--c:${typeInfo(o.type ?? defaultTypeFor(o)).color}`}
                    />
                  {:else if o.polygonPx}
                    <polygon
                      points={o.polygonPx.map((q) => `${q.x},${q.y}`).join(" ")}
                      class="t5"
                      style={`--c:${typeInfo(o.type ?? defaultTypeFor(o)).color}`}
                    />
                  {/if}
                {/each}
                {#if sector}
                  <path class="sector" d={sector.d} />
                  <line class="ray" x1={sector.a.x} y1={sector.a.y} x2={sector.left.x} y2={sector.left.y} />
                  <line class="ray" x1={sector.a.x} y1={sector.a.y} x2={sector.right.x} y2={sector.right.y} />
                  <line
                    class="axis5"
                    x1={sector.a.x}
                    y1={sector.a.y}
                    x2={sector.b.x}
                    y2={sector.b.y}
                    stroke-dasharray="4 4"
                  />
                  <circle class="pt-from" cx={sector.a.x} cy={sector.a.y} r={vPtR} />
                  <circle class="pt-to" cx={sector.b.x} cy={sector.b.y} r={vPtR} />
                  <circle class="pt-to-in" cx={sector.b.x} cy={sector.b.y} r={vPtR * 0.4} />
                  <text
                    x={sector.a.x + vPtR * 1.5}
                    y={sector.a.y - vPtR * 1.2}
                    class="pt-label"
                    style={`font-size:${vLabelPx.toFixed(1)}px;stroke-width:${(vLabelPx * 0.28).toFixed(1)}px`}
                    >от</text
                  >
                  <text
                    x={sector.b.x + vPtR * 1.5}
                    y={sector.b.y - vPtR * 1.2}
                    class="pt-label"
                    style={`font-size:${vLabelPx.toFixed(1)}px;stroke-width:${(vLabelPx * 0.28).toFixed(1)}px`}
                    >к</text
                  >
                {/if}
              </svg>
            </div>
            {#if !viewCfg}
              <div class="s5-hint">
                {pickTarget === "from"
                  ? "1 · Коснись на плане объекта, откуда смотрим"
                  : "2 · Теперь коснись цели, куда смотрим"}
              </div>
            {/if}
            <div class="plan-zoom" aria-label="Масштаб плана">
              <button class="zbtn" aria-label="Уменьшить план" onclick={() => zoomBy(0.8)}>−</button>
              <button class="zbtn" aria-label="Увеличить план" onclick={() => zoomBy(1.25)}>+</button>
              <button class="zbtn wide" onclick={resetView}>Весь план</button>
            </div>
            <span class="zlabel">{Math.round(zoom * 100)}%</span>
          </div>
        </div>

        <div class="s5-side">
          <div class="pick-row">
            <button
              class={pickTarget === "from" ? "pick-btn active" : "pick-btn"}
              onclick={() => (pickTarget = "from")}
            >
              <span class="pick-n">1</span>
              <span class="pick-t">
                <b>Откуда смотрим</b>
                <small>{draft5?.from
                    ? "выбрано"
                    : viewCfg?.fromObjId
                      ? "задано по объекту"
                      : viewCfg
                        ? "своя точка"
                        : "коснись объекта на плане"}</small>
              </span>
            </button>
            <button
              class={pickTarget === "to" ? "pick-btn active" : "pick-btn"}
              onclick={() => (pickTarget = "to")}
            >
              <span class="pick-n">2</span>
              <span class="pick-t">
                <b>Куда смотрим</b>
                <small>{draft5?.to
                    ? "выбрано"
                    : viewCfg?.toObjId
                      ? "задано по объекту"
                      : viewCfg
                        ? "своя точка"
                        : "коснись цели на плане"}</small>
              </span>
            </button>
          </div>

          <details class="s5-more" open={viewCfg !== null}>
            <summary>Другие способы задать точки</summary>
            <div class="s5-more-body">
              <div class="seg5" role="group" aria-label="Как задать точки">
                <button
                  class={(viewCfg?.mode ?? "objects") === "objects" ? "tool active" : "tool"}
                  onclick={() => setView({ mode: "objects" })}>Объекты</button
                >
                <button
                  class={viewCfg?.mode === "meters" ? "tool active" : "tool"}
                  onclick={() => setView({ mode: "meters", fromObjId: undefined, toObjId: undefined })}
                  >Метры</button
                >
                <button
                  class={viewCfg?.mode === "compass" ? "tool active" : "tool"}
                  onclick={() => setView({ mode: "compass", compass: viewCfg?.compass ?? "S>N" })}
                  >Стороны света</button
                >
              </div>

              {#if (viewCfg?.mode ?? "objects") === "objects"}
                <label class="vp-field">
                  <span class="muted">От</span>
                  <select
                    value={viewCfg?.fromObjId ?? ""}
                    onchange={(e) => pickObj("from", e.currentTarget.value)}
                  >
                    <option value="">— своя точка —</option>
                    {#each objects as o, i (o.id)}
                      <option value={o.id}>{objLabel(o, i)}</option>
                    {/each}
                  </select>
                </label>
                <label class="vp-field">
                  <span class="muted">К</span>
                  <select
                    value={viewCfg?.toObjId ?? ""}
                    onchange={(e) => pickObj("to", e.currentTarget.value)}
                  >
                    <option value="">— своя точка —</option>
                    {#each objects as o, i (o.id)}
                      <option value={o.id}>{objLabel(o, i)}</option>
                    {/each}
                  </select>
                </label>
                {#if viewCfg}
                  <div class="h-row">
                    <span class="muted">Отступ глаза от края</span>
                    <div class="stepper">
                      <button class="zbtn" aria-label="Меньше отступ" onclick={() => bumpOffset(-0.1)}>−</button>
                      <span class="h-val">{fmt(viewCfg.offsetM ?? OFFSET_DEFAULT)} м</span>
                      <button class="zbtn" aria-label="Больше отступ" onclick={() => bumpOffset(0.1)}>+</button>
                    </div>
                  </div>
                {/if}
              {:else if viewCfg?.mode === "meters" && vpts}
                <div class="m-grid">
                  <label class="vp-field">
                    <span class="muted">От · x, м</span>
                    <input
                      type="text"
                      inputmode="decimal"
                      value={(Math.round(vpts.from.x * 100) / 100).toString().replace(".", ",")}
                      onchange={(e) => setMeters("from", "x", e.currentTarget.value)}
                    />
                  </label>
                  <label class="vp-field">
                    <span class="muted">От · y, м</span>
                    <input
                      type="text"
                      inputmode="decimal"
                      value={(Math.round(vpts.from.y * 100) / 100).toString().replace(".", ",")}
                      onchange={(e) => setMeters("from", "y", e.currentTarget.value)}
                    />
                  </label>
                  <label class="vp-field">
                    <span class="muted">К · x, м</span>
                    <input
                      type="text"
                      inputmode="decimal"
                      value={(Math.round(vpts.to.x * 100) / 100).toString().replace(".", ",")}
                      onchange={(e) => setMeters("to", "x", e.currentTarget.value)}
                    />
                  </label>
                  <label class="vp-field">
                    <span class="muted">К · y, м</span>
                    <input
                      type="text"
                      inputmode="decimal"
                      value={(Math.round(vpts.to.y * 100) / 100).toString().replace(".", ",")}
                      onchange={(e) => setMeters("to", "y", e.currentTarget.value)}
                    />
                  </label>
                </div>
              {:else if viewCfg?.mode === "compass"}
                <label class="vp-field">
                  <span class="muted">Направление взгляда</span>
                  <select
                    value={viewCfg.compass ?? "S>N"}
                    onchange={(e) => setView({ compass: e.currentTarget.value as ViewConfig["compass"] })}
                  >
                    {#each COMPASS_OPTIONS as c (c.id)}
                      <option value={c.id}>{c.label}</option>
                    {/each}
                  </select>
                </label>
                <p class="muted small">Глаз ставится на край участка; точку можно перетащить на плане.</p>
              {/if}
            </div>
          </details>

          {#if viewCfg && vpts}
            {#if insideEye}
              <div class="warn-box">
                <span
                  >Глаз внутри объекта «{insideEye.name ??
                    typeInfo(insideEye.type ?? defaultTypeFor(insideEye)).label}».</span
                >
                <button class="btn small" onclick={moveEyeOut}>Сдвинуть точку</button>
              </div>
            {/if}
            {#if tooFar}
              <div class="warn-box">
                <span>Цель дальше глубины: {fmt(vdist)} м при {viewCfg.depthM} м.</span>
                <button class="btn small" onclick={raiseDepth} disabled={vdist > DEPTH_MAX}
                  >Увеличить до {Math.min(DEPTH_MAX, Math.ceil(vdist))} м</button
                >
              </div>
            {/if}

            <div class="card s5-card">
              <div class="h-row">
                <span>Глубина отрисовки</span>
                <strong>{viewCfg.depthM} м</strong>
              </div>
              <input
                class="range"
                type="range"
                min={DEPTH_MIN}
                max={DEPTH_MAX}
                step="1"
                value={viewCfg.depthM}
                aria-label="Глубина отрисовки"
                oninput={(e) => setDepthValue(e.currentTarget.value)}
              />
              <div class="h-row">
                <span class="muted">До {toLabel}</span>
                <span>{fmt(vdist)} м</span>
              </div>
              <div class="seg5" role="group" aria-label="Возраст посадок">
                <button
                  class={viewCfg.age === "now" ? "tool active" : "tool"}
                  onclick={() => setView({ age: "now" })}>Сейчас</button
                >
                <button
                  class={viewCfg.age === "adult" ? "tool active" : "tool"}
                  onclick={() => setView({ age: "adult" })}>Взрослые</button
                >
              </div>
            </div>
          {/if}

          <button class="btn primary block" onclick={next} disabled={!viewCfg}>Построить</button>
        </div>
      </div>
    {:else}
      <div class="card notice">Сначала задайте типы и высоты на шаге 4.</div>
    {/if}
  {:else if step === 6}
    {#if project.objects && project.objects.length && viewCfg && scene6}
      <div class="stat-line">
        {project.name} · {viewCfg.age === "now" ? "сейчас" : "взрослые"} · глубина {viewCfg.depthM} м
      </div>

      <div class="s5-grid">
        <div class="s5-plan">
          <svg
            class="s6-svg"
            viewBox={`0 0 ${IMG_W} ${IMG_H}`}
            role="img"
            aria-label="Объёмы участка в перспективе"
            onpointerdown={tapScene}
          >
            <rect x="0" y="0" width={IMG_W} height={IMG_H} fill="#ffffff" />
            <line class="s6-horizon" x1="0" y1={scene6.horizon} x2={IMG_W} y2={scene6.horizon} />
            {#each scene6.faces as f, fi (f.id + ":" + fi)}
              <polygon
                points={f.pts.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ")}
                fill={f.fill}
                stroke={f.id === s6sel ? "#3f7a4e" : f.stroke}
                stroke-width={f.id === s6sel ? 1.9 : 1.05}
                stroke-linejoin="round"
                vector-effect="non-scaling-stroke"
              />
              {#if f.lines}
                {#each f.lines as ln, li (li)}
                  <polyline
                    points={ln.map((q) => `${q.x.toFixed(1)},${q.y.toFixed(1)}`).join(" ")}
                    fill="none"
                    stroke={f.stroke}
                    stroke-width="0.75"
                    stroke-linejoin="round"
                    vector-effect="non-scaling-stroke"
                    opacity="0.55"
                  />
                {/each}
              {/if}
            {/each}
          </svg>
          <p class="muted small s6-tip">
            {s6sel
              ? `Выбрано: № ${sel6n} · ${sel6?.name ?? (sel6 ? typeInfo(sel6.type ?? defaultTypeFor(sel6)).label : "")}`
              : "Коснись объёма — откроются тип, размеры и высота"}
          </p>
        </div>

        <div class="s5-side">
          {#if scene6.big}
            <div class="warn-box">
              <span>«{scene6.big.label}» закрывает больше трети кадра.</span>
              <button class="btn small" onclick={() => hideInView(scene6.big!.id)}>Скрыть в этом виде</button>
            </div>
          {/if}
          {#if hidden6.length}
            <div class="warn-box">
              <span>Скрыто в этом виде: {hidden6.length}.</span>
              <button class="btn small" onclick={unhideAll}>Вернуть</button>
            </div>
          {/if}

          {#if sel6}
            <div class="card s5-card">
              <div class="h-row">
                <strong>
                  № {sel6n} · {sel6.name ?? typeInfo(sel6.type ?? defaultTypeFor(sel6)).label}
                </strong>
                <button class="zbtn" aria-label="Закрыть" onclick={() => (s6sel = null)}>×</button>
              </div>
              <div class="muted small">
                {sel6.kind === "plant"
                  ? `крона ${fmt(sel6.diameterM)} м`
                  : `размер ${fmt(sel6.diameterM)} м`} · {typeInfo(sel6.type ?? defaultTypeFor(sel6)).label}
              </div>
              <div class="h-row">
                <span class="muted">Высота {viewCfg.age === "now" ? "сейчас" : "взрослого"}</span>
                <div class="stepper">
                  <button class="zbtn" aria-label="Меньше" onclick={() => bump6(sel6, -0.1)}>−</button>
                  <input
                    class="h-input"
                    type="text"
                    inputmode="decimal"
                    value={fmt(objHeight(sel6, viewCfg.age))}
                    onchange={(e) => setHeight6Text(sel6, e.currentTarget.value)}
                    aria-label="Высота, метры"
                  />
                  <span class="muted">м</span>
                  <button class="zbtn" aria-label="Больше" onclick={() => bump6(sel6, 0.1)}>+</button>
                </div>
              </div>
              <button class="btn small" onclick={() => (s6sel = null)}>Готово</button>
            </div>
          {/if}

          <div class="card s5-card">
            <div class="h-row">
              <span>Высота глаз</span>
              <strong>{fmt(eyeH6)} м</strong>
            </div>
            <input
              class="range"
              type="range"
              min={EYE_MIN}
              max={EYE_MAX}
              step="0.1"
              value={eyeH6}
              aria-label="Высота глаз"
              oninput={(e) => setEyeH(e.currentTarget.value)}
            />
            <div class="h-row">
              <span>Угол обзора</span>
              <strong>{fov6}°</strong>
            </div>
            <input
              class="range"
              type="range"
              min={FOV_MIN}
              max={FOV_MAX}
              step="1"
              value={fov6}
              aria-label="Угол обзора"
              oninput={(e) => setFov6(e.currentTarget.value)}
            />
            <div class="seg5" role="group" aria-label="Возраст посадок">
              <button
                class={viewCfg.age === "now" ? "tool active" : "tool"}
                onclick={() => setView({ age: "now" })}>Сейчас</button
              >
              <button
                class={viewCfg.age === "adult" ? "tool active" : "tool"}
                onclick={() => setView({ age: "adult" })}>Взрослые</button
              >
            </div>
          </div>

          <button class="btn primary block" onclick={next}>Дальше: скетч</button>
        </div>
      </div>
    {:else}
      <div class="card notice">Сначала выберите точки «от» и «к» на шаге 5.</div>
    {/if}
  {:else if step === 7}
    {#if project.objects && project.objects.length && viewCfg && lib7}
      <div class="s5-grid">
        <div class="s5-plan">
          <div class="s7-pic">{@html pic7}</div>
          <div class="seg5 s7-seg" role="group" aria-label="Что показать">
            <button
              class={s7mode === "sketch" ? "tool active" : "tool"}
              onclick={() => (s7mode = "sketch")}>Скетч</button
            >
            <button
              class={s7mode === "volumes" ? "tool active" : "tool"}
              onclick={() => (s7mode = "volumes")}>Объёмы</button
            >
          </div>
        </div>

        <div class="s5-side">
          <div class="s7-views-head">
            <strong>Виды этого плана</strong>
            <span class="muted small">{views7.length}</span>
          </div>

          {#each views7 as v (v.id)}
            <div class={viewCfg && sameCfg(v.cfg, viewCfg) ? "s7-view active" : "s7-view"}>
              <div class="s7-view-top">
                <input
                  class="s7-name"
                  value={v.name}
                  aria-label="Название вида"
                  onchange={(e) => renameView7(v.id, e.currentTarget.value)}
                />
                <button
                  class={viewCfg && sameCfg(v.cfg, viewCfg) ? "tool active" : "tool"}
                  onclick={() => pickView7(v.id)}
                >
                  {viewCfg && sameCfg(v.cfg, viewCfg) ? "Показан" : "Показать"}
                </button>
              </div>
              <div class="s7-view-meta">
                <span class="muted small">
                  {v.cfg.age === "now" ? "сейчас" : "взрослые"} · глубина {v.cfg.depthM} м · {fmt(
                    v.cfg.eyeH ?? EYE_DEFAULT,
                  )} м / {v.cfg.fov ?? FOV_DEFAULT}°
                </span>
                <span class="s7-view-actions">
                  <button class="btn small" onclick={() => copyView7(v.id)}>Копия</button>
                  <button class="btn small" onclick={() => deleteView7(v.id)}>Удалить</button>
                </span>
              </div>
              {#if v.sig !== sig7}
                <div class="warn-box">
                  <span>План изменился — старый скетч пора обновить.</span>
                  <button class="btn small" onclick={() => refreshView7(v.id)}>Обновить</button>
                </div>
              {/if}
            </div>
          {/each}

          <button class="btn block" onclick={newView7}>+ Новый вид</button>

          {#if views7.filter((v) => v.sig !== sig7).length > 1}
            <button class="btn block" onclick={refreshAllViews7}>Обновить все виды</button>
          {/if}

          <div class="s7-actions">
            <button class="btn" onclick={() => (fs7 = true)}>Во весь экран</button>
            <button class="btn" onclick={share7} disabled={s7busy}>Поделиться</button>
            <button class="btn primary" onclick={download7} disabled={s7busy}>Сохранить PNG</button>
          </div>
          <p class="muted small">PNG 4:3, 3200 × 2400 точек, белый фон.</p>
          {#if sketchMeta7}
            <p class="muted small" data-testid="sketch-meta">
              Скетч сохранён в план: {new Date(sketchMeta7.createdAt).toLocaleString("ru-RU")} · {sketchMeta7.width} × {sketchMeta7.height} · {(sketchMeta7.bytes / 1024).toFixed(0)} КБ
            </p>
          {/if}
        </div>
      </div>
    {:else if !project.objects || !project.objects.length}
      <div class="card notice">Сначала распознайте объекты и задайте вид.</div>
    {:else if !viewCfg}
      <div class="card notice">Сначала выберите точки «от» и «к» на шаге 5.</div>
    {:else}
      <div class="card notice">Загружаю библиотеку рисунков…</div>
    {/if}
  {/if}

  {#if cropRaster}
    <CropDialog raster={cropRaster} onCancel={() => (cropKind = null)} onApply={applyCrop} />
  {/if}

  {#if loupe && gridRaster}
    <div
      class="loupe"
      style={`left:${loupe.cx}px; top:${loupe.cy - 104}px`}
      aria-hidden="true"
    >
      <div
        class="loupe-img"
        style={`background-image:url(${gridRaster.dataUrl}); background-size:${(gridRaster.width * loupe.z).toFixed(1)}px ${(gridRaster.height * loupe.z).toFixed(1)}px; background-position:${(64 - loupe.px * loupe.z).toFixed(1)}px ${(64 - loupe.py * loupe.z).toFixed(1)}px`}
      ></div>
      <span class="loupe-cross"></span>
    </div>
  {/if}

  {#if fs7 && pic7}
    <div class="fs7" role="dialog" aria-modal="true" aria-label="Скетч на весь экран">
      <button class="btn small fs7-close" onclick={() => (fs7 = false)}>Закрыть</button>
      <div class="fs7-body">{@html pic7}</div>
    </div>
  {/if}

  {#if helpOpen}
    <button class="help-backdrop" aria-label="Закрыть инструкцию" onclick={closeHelp}></button>
    <div
      class="help-sheet"
      role="dialog"
      aria-modal="true"
      aria-label={step === 1 ? "Как снять план в Procreate" : `Инструкция к шагу ${step}`}
    >
      <div class="row">
        <strong>{step === 1 ? "Как снять план в Procreate" : `Шаг ${step}: ${titles[step] ?? ""}`}</strong>
        <button class="icon-btn" aria-label="Закрыть" onclick={closeHelp}>×</button>
      </div>
      {#if step === 1}
        <ProcreateHelp focus={helpFocus} />
      {:else if stepHelp[step]}
        <div class="card help-step">
          <p><strong>Что сделать.</strong> {stepHelp[step].what}</p>
          <p><strong>Пример.</strong> {stepHelp[step].example}</p>
          <p><strong>Частая ошибка.</strong> {stepHelp[step].mistake}</p>
        </div>
        {#if helpFocus != null || step === 2}
          <h3 class="help-sub">Как снять план в Procreate</h3>
          <ProcreateHelp focus={helpFocus} />
        {/if}
      {/if}
      <div class="help-foot">
        <span class="muted small">Названия пунктов Procreate сверены с твоей версией: «Действия» → «Холст» → «Направляющие»; слои — снять галочку.</span>
        <a class="muted small" href="#/about" onclick={closeHelp}>О приложении · версия {__APP_VERSION__}</a>
      </div>
    </div>
  {/if}
</div>



<style>
  .head { display: flex; align-items: center; gap: 8px; }
  .titles { flex: 1; display: grid; gap: 2px; }
  .titles h1 { font-size: 22px; }
  .icon-btn {
    width: 44px; height: 44px; flex: none;
    border-radius: 50%; border: 1px solid var(--line); background: var(--surface);
    font-size: 20px; line-height: 1; font-weight: 600; cursor: pointer; color: var(--accent);
    display: grid; place-items: center; padding: 0;
  }
  .progress { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; margin: 14px 0 18px; }
  .progress span { height: 4px; border-radius: 2px; background: var(--line); }
  .progress span.on { background: var(--accent); }
  .lead { font-weight: 600; margin-bottom: 10px; }
  .slot {
    position: relative; display: grid; gap: 6px; margin-bottom: 12px; cursor: pointer;
    border-style: dashed;
  }
  .slot input { position: absolute; inset: 0; opacity: 0; cursor: pointer; width: 100%; height: 100%; }
  .slot-title { font-weight: 700; }
  .slot-title em { font-style: normal; font-weight: 500; color: var(--muted); font-size: 12px; margin-left: 6px; }
  .slot img { width: 100%; max-height: 240px; object-fit: contain; border-radius: 10px; margin-top: 6px; background: #faf9f5; }
  .add { color: var(--accent); font-weight: 600; margin-top: 8px; }
  .change { color: var(--accent); font-weight: 600; }
  .how { margin-top: 6px; }
  .how summary { font-weight: 600; cursor: pointer; }
  .how ol { margin: 10px 0 0; padding-left: 20px; font-size: 14px; line-height: 1.55; color: var(--muted); }
  .soon { margin-top: 8px; display: grid; gap: 8px; }
  .notice { margin-bottom: 12px; color: var(--muted); font-size: 14px; }
  .notice.warn { color: var(--warn); }
  .status { margin-bottom: 10px; font-weight: 600; color: var(--accent); }
  .plan-wrap { position: relative; border-radius: 14px; overflow: hidden; border: 1px solid var(--line); background: #fff; margin-bottom: 12px; }
  .plan-wrap img { display: block; width: 100%; height: auto; }
  .plan-wrap img.align-ghost { position: absolute; opacity: 0.4; pointer-events: none; mix-blend-mode: multiply; }
  .plan-wrap svg { position: absolute; inset: 0; width: 100%; height: 100%; }
  .plan-wrap svg.measuring { cursor: crosshair; }
  .plan-wrap svg line { stroke: rgba(35, 84, 180, 0.45); stroke-width: 1.4; vector-effect: non-scaling-stroke; }
  .plan-wrap svg line.measure { stroke: #b26a1f; stroke-width: 2.4; stroke-dasharray: 6 4; }
  .plan-wrap svg circle.pt { fill: rgba(178, 106, 31, 0.9); }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 10px; }
  .stepper { display: flex; align-items: center; gap: 10px; }
  .stepper button {
    width: 44px; height: 44px; border-radius: 12px; border: 1px solid var(--line);
    background: var(--surface); font-size: 22px; cursor: pointer;
  }
  .stepper strong { min-width: 52px; text-align: center; }
  .north { display: flex; align-items: center; gap: 10px; }
  .arrow { font-size: 22px; display: inline-block; color: var(--accent); }
  .north input { width: 130px; }
  .measure-btn { margin-bottom: 10px; }
  .scale-card { display: grid; gap: 10px; }
  .num {
    width: 96px; min-height: 44px; padding: 0 10px; border-radius: 12px;
    border: 1px solid var(--line); background: #fff; font: inherit; text-align: right; color: var(--ink);
  }
  .plan-wrap svg circle.obj { fill: rgba(47, 93, 58, 0.12); stroke: #2f5d3a; stroke-width: 2; vector-effect: non-scaling-stroke; }
  .plan-wrap svg circle.obj.doubt { stroke: #b26a1f; stroke-dasharray: 6 4; fill: rgba(178, 106, 31, 0.08); }
  .plan-wrap svg circle.obj.inner { stroke-dasharray: 2 3; fill: none; opacity: 0.7; }
  .plan-wrap svg circle.obj.sel { stroke: #1d4ed8; fill: rgba(29, 78, 216, 0.15); stroke-width: 3; }
  .plan-wrap svg.dragging { touch-action: none; }
  .tools { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; margin-bottom: 8px; }
  .tool { min-height: 44px; padding: 0 12px; border-radius: 999px; border: 1px solid var(--line); background: #fff; color: var(--accent); font: inherit; font-size: 14px; font-weight: 600; }
  .tool.active { background: var(--accent); color: #fff; border-color: var(--accent); }
  .tools .hint { flex-basis: 100%; font-size: 13px; }
  .plan-wrap svg polygon.shape { stroke-width: 2; vector-effect: non-scaling-stroke; }
  .plan-wrap svg polygon.shape.pond { fill: rgba(70, 140, 200, 0.2); stroke: #2b6fa0; }
  .plan-wrap svg polygon.shape.path { fill: rgba(178, 106, 31, 0.12); stroke: #b26a1f; }
  .plan-wrap svg polygon.shape.contour { fill: rgba(47, 93, 58, 0.1); stroke: #2f5d3a; stroke-dasharray: 5 3; }
  .plan-wrap svg polygon.shape.sel { stroke: #1d4ed8; stroke-width: 3; }
  .plan-wrap svg polyline.draft { fill: none; stroke: #1d4ed8; stroke-width: 2; stroke-dasharray: 4 4; vector-effect: non-scaling-stroke; }
  .plan-wrap svg circle.draft-pt { fill: #1d4ed8; stroke: #fff; stroke-width: 1; vector-effect: non-scaling-stroke; }
  .plan-wrap svg polygon.shape.building { fill: rgba(60, 60, 60, 0.1); stroke: #333; }
  .plan-wrap svg text.num-label {
    font-size: 44px; font-weight: 700; fill: #1f2937; paint-order: stroke;
    stroke: #fff; stroke-width: 12px; stroke-linejoin: round; pointer-events: none;
  }
  .plan-wrap svg circle.handle-pt { fill: #fff; stroke: #1d4ed8; stroke-width: 3; vector-effect: non-scaling-stroke; }
  .plan-wrap .canvas { position: relative; transform-origin: 0 0; }
  .plan-wrap { touch-action: none; }
  .plan-wrap.square { aspect-ratio: 1 / 1; width: calc(100% - 8px); margin-left: auto; margin-right: auto; }
  .plan-wrap.square .canvas { position: absolute; left: 0; top: 0; }
  .plan-wrap.square .canvas img { width: 100%; height: 100%; }
  .review-slot { min-height: 106px; margin-bottom: 8px; }
  .review-slot .card.review { padding: 12px; gap: 6px; }
  .review-slot .review-actions .btn { min-height: 42px; padding: 0 8px; font-size: 13px; }
  .stat-line {
    font-size: 13px; font-weight: 700; color: var(--accent); margin: 0 0 6px;
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
  }
  .card.tip { margin-bottom: 8px; padding: 8px 12px; }
  .card.tip summary { font-size: 13px; font-weight: 600; color: var(--warn); }
  .plan-zoom {
    position: absolute; right: 6px; top: 6px; display: flex; flex-wrap: wrap; gap: 6px;
    justify-content: flex-end; width: 92px; z-index: 6;
  }
  .zbtn {
    width: 40px; height: 40px; border-radius: 50%; border: 1px solid var(--line); background: rgba(255, 255, 255, 0.92);
    font-size: 18px; font-weight: 700; color: var(--accent); display: flex; align-items: center; justify-content: center;
    cursor: pointer; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.12);
  }
  .zbtn.wide { width: auto; padding: 0 12px; font-size: 12px; height: 34px; border-radius: 999px; }
  .zlabel {
    position: absolute; left: 8px; top: 8px; padding: 2px 6px; border-radius: 6px; background: rgba(255, 255, 255, 0.85);
    font-size: 11px; color: var(--muted); z-index: 5; pointer-events: none;
  }
  .review-slot .card { margin-bottom: 0; }
  .card.sheet {
    position: fixed; left: 8px; right: 8px; bottom: 10px; z-index: 40; margin: 0;
    box-shadow: 0 -8px 28px rgba(0, 0, 0, 0.18); border: 1px solid var(--line); background: #fff;
  }
  .card.sheet.review { display: grid; gap: 10px; }
  .tools .hint { min-height: 18px; }
  .progress .seg { height: 10px; border: 0; padding: 0; border-radius: 2px; background: var(--line); cursor: pointer; }
  .progress .seg.on { background: var(--accent); }
  .progress span { height: 10px; }
  .review { margin-bottom: 12px; display: grid; gap: 10px; }
  .screen.wide { max-width: 1080px; }
  .split { display: block; }
  .s4-grid { display: block; }
  .s5-grid { display: block; }
  .s7-pic {
    border-radius: 14px; overflow: hidden; border: 1px solid var(--line); background: #fff;
  }
  .s7-pic :global(svg) { display: block; width: 100%; height: auto; }
  .s7-seg { margin-top: 8px; }
  .s7-views-head { display: flex; align-items: baseline; justify-content: space-between; }
  .s7-view {
    display: grid; gap: 8px; padding: 10px; border-radius: 14px; border: 1px solid var(--line);
    background: #fff;
  }
  .s7-view.active { border-color: var(--accent); background: #f1f7f0; }
  .s7-view-top { display: flex; gap: 8px; align-items: center; }
  .s7-name {
    flex: 1; min-width: 0; min-height: 38px; border: 1px solid var(--line); border-radius: 12px;
    background: #fff; padding: 0 10px; font: inherit; font-size: 14px; color: var(--ink);
  }
  .s7-view-top .tool { flex: none; min-height: 38px; padding: 0 12px; font-size: 13px; }
  .s7-view-meta { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
  .s7-view-actions { display: flex; gap: 6px; }
  .s7-view-actions .btn, .s7-view .warn-box .btn { min-height: 36px; padding: 0 12px; font-size: 13px; }
  .s7-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .s6-svg {
    width: 100%; height: auto; display: block; border-radius: 14px; border: 1px solid var(--line);
    background: #fff; touch-action: manipulation;
  }
  .s6-horizon { stroke: #d9d4c7; stroke-dasharray: 6 6; vector-effect: non-scaling-stroke; }
  .s6-tip { margin: 6px 2px 0; }
  .h-input {
    width: 58px; min-height: 34px; text-align: center; border: 1px solid var(--line);
    border-radius: 999px; font: inherit; font-size: 14px; background: #fff; padding: 0 6px;
  }
  .pick-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .pick-btn {
    display: flex; gap: 8px; align-items: flex-start; text-align: left; padding: 10px;
    border: 1px solid var(--line); border-radius: 14px; background: #fff; color: var(--ink);
    font: inherit; min-height: 64px;
  }
  .pick-btn.active { border-color: var(--accent); background: #f1f7f0; }
  .pick-n {
    flex: none; width: 24px; height: 24px; border-radius: 50%; background: var(--line);
    display: grid; place-items: center; font-size: 13px; font-weight: 700; color: var(--ink);
  }
  .pick-btn.active .pick-n { background: var(--accent); color: #fff; }
  .pick-t { display: grid; gap: 2px; font-size: 13px; line-height: 1.25; }
  .pick-t b { font-weight: 600; }
  .pick-t small { color: var(--muted); font-size: 11px; }
  .s5-more { border: 1px solid var(--line); border-radius: 14px; background: #fff; padding: 0 12px; }
  .s5-more > summary { cursor: pointer; padding: 10px 0; font-size: 13px; font-weight: 600; color: var(--accent); }
  .s5-more-body { display: grid; gap: 10px; padding: 0 0 12px; }
  .s5-hint {
    position: absolute; left: 8px; right: 8px; bottom: 8px; padding: 8px 12px; border-radius: 12px;
    background: rgba(255, 255, 255, 0.94); border: 1px solid var(--line); font-size: 13px;
    text-align: center; pointer-events: none;
  }
  .s5-side { display: grid; gap: 10px; }
  .seg5 { display: flex; gap: 6px; }
  .seg5 .tool { flex: 1; min-height: 40px; font-size: 13px; padding: 0 8px; }
  .vp-field { display: grid; gap: 4px; }
  .vp-field select, .vp-field input {
    min-height: 40px; border: 1px solid var(--line); border-radius: 12px; background: #fff;
    padding: 0 10px; font: inherit; width: 100%;
  }
  .m-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
  .warn-box {
    display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between;
    padding: 10px 12px; border-radius: 12px; background: #fff4e5; border: 1px solid #f0c48a;
    font-size: 13px;
  }
  .warn-box .btn { min-height: 36px; padding: 0 12px; font-size: 13px; }
  .s5-card { display: grid; gap: 8px; padding: 12px; border-radius: 14px; }
  .range { width: 100%; accent-color: var(--accent); }
  .small { font-size: 12px; }
  .plan-wrap svg circle.t5, .plan-wrap svg polygon.t5 {
    fill: var(--c); fill-opacity: 0.22; stroke: var(--c); stroke-width: 2; vector-effect: non-scaling-stroke;
  }
  .plan-wrap svg .sector {
    fill: rgba(58, 124, 165, 0.16); stroke: rgba(58, 124, 165, 0.5); stroke-width: 1.4;
    vector-effect: non-scaling-stroke;
  }
  .plan-wrap svg .ray { stroke: rgba(29, 78, 216, 0.75); stroke-width: 1.4; vector-effect: non-scaling-stroke; }
  .plan-wrap svg .axis5 {
    stroke: #1d4ed8; stroke-width: 1.5; vector-effect: non-scaling-stroke; opacity: 0.75;
  }
  .plan-wrap svg .pt-from { fill: #1d4ed8; stroke: #fff; stroke-width: 2; vector-effect: non-scaling-stroke; }
  .plan-wrap svg .pt-to { fill: #fff; stroke: #1d4ed8; stroke-width: 2.4; vector-effect: non-scaling-stroke; }
  .plan-wrap svg .pt-to-in { fill: #1d4ed8; }
  .plan-wrap svg .pt-label {
    fill: #1d4ed8; font-weight: 700; paint-order: stroke; stroke: #fff; stroke-linejoin: round;
  }
  .s4-side { display: contents; }
  .s4-table { display: none; }
  .s4-panel {
    position: fixed; left: 8px; right: 8px; bottom: 10px; z-index: 40; margin: 0; gap: 5px;
    max-height: 62vh; overflow-y: auto; background: #fff; border: 1px solid var(--line);
    padding: 9px 11px; box-shadow: 0 -8px 28px rgba(0, 0, 0, 0.18);
  }
  .s4-panel .row { gap: 6px; }
  .s4-panel .row strong { font-size: 14px; }
  .s4-panel .row .muted { font-size: 12px; }
  .import-card { display: grid; gap: 8px; }
  .missing-list { list-style: none; margin: 0; padding: 0; display: grid; gap: 6px; }
  .missing-list li { display: flex; align-items: center; gap: 6px; justify-content: space-between; font-size: 14px; }
  .missing-list li > span { flex: 1; min-width: 0; }
  .s1-copy { flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
  .help-backdrop {
    position: fixed; inset: 0; border: 0; padding: 0; background: rgba(20, 24, 18, 0.4); z-index: 50;
  }
  .help-sheet {
    position: fixed; left: 0; right: 0; bottom: 0; margin: 0 auto; max-width: 760px;
    max-height: 88vh; overflow: auto; background: var(--bg); z-index: 51;
    border-radius: 18px 18px 0 0; padding: 14px 14px calc(16px + env(safe-area-inset-bottom));
    display: grid; gap: 10px; box-shadow: 0 -8px 30px rgba(0, 0, 0, 0.18);
    scrollbar-width: thin;
  }
  .loupe {
    position: fixed; width: 132px; height: 132px; border-radius: 50%; overflow: hidden; z-index: 65;
    transform: translate(-50%, -50%); border: 2px solid var(--accent); background: #fff;
    box-shadow: 0 6px 20px rgba(0, 0, 0, 0.25); pointer-events: none;
  }
  .loupe-img { width: 100%; height: 100%; background-repeat: no-repeat; }
  .loupe-cross {
    position: absolute; left: 50%; top: 50%; width: 18px; height: 18px; transform: translate(-50%, -50%);
    border: 1px solid var(--accent); border-radius: 50%;
  }
  .fs7 {
    position: fixed; inset: 0; z-index: 70; background: #ffffff; display: grid; place-items: center;
  }
  .fs7-body { width: 100vw; height: 100vh; display: grid; place-items: center; }
  .fs7-body :global(svg) { width: 100%; height: 100%; max-width: 100vw; max-height: 100vh; }
  .fs7-close { position: absolute; top: 12px; right: 12px; z-index: 71; }
  .crop-btn { justify-self: start; }
  .draw-choice { display: grid; gap: 6px; margin-top: 4px; }
  .drawing-row { display: flex; flex-wrap: wrap; gap: 8px; }
  .drawing-chip {
    display: grid; justify-items: center; gap: 3px; width: 92px; padding: 6px 4px;
    background: var(--surface); border: 1px solid var(--line); border-radius: 12px; cursor: pointer;
    font-size: 11px; line-height: 1.2; color: var(--muted);
  }
  .drawing-chip svg { width: 54px; height: 54px; display: block; }
  .drawing-chip.active { border-color: var(--accent); background: var(--accent-soft); color: var(--ink); }
  .help-step { display: grid; gap: 8px; }
  .help-step p { font-size: 14px; }
  .help-sub { font-size: 15px; margin: 4px 0 0; }
  .help-foot { display: grid; gap: 6px; }
  .align-card { display: grid; gap: 10px; }
  .align-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
  .align-cell { display: grid; gap: 4px; min-width: 0; }
  .align-pick {
    position: relative; border: 1px solid var(--line); border-radius: 12px;
    overflow: hidden; cursor: crosshair; touch-action: manipulation;
    padding: 0; background: none; width: 100%; display: block;
  }
  .align-pick img { display: block; width: 100%; height: auto; }
  .align-dot {
    position: absolute; width: 8px; height: 8px; margin: -4px 0 0 -4px; border-radius: 50%;
    background: var(--accent); border: 1.5px solid #fff; box-shadow: 0 0 0 1px var(--accent);
    pointer-events: none; transform: translateZ(0);
  }
  .align-dot.fine { width: 4px; height: 4px; margin: -2px 0 0 -2px; box-shadow: none; border-width: 1px; }
  .align-pick { touch-action: none; }
  .align-loupe {
    position: fixed; left: 50%; top: 92px; transform: translateX(-50%);
    width: 128px; height: 128px; border-radius: 50%; z-index: 90;
    border: 2px solid var(--accent); background-color: #fff; background-repeat: no-repeat;
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.28); pointer-events: none; overflow: hidden;
  }
  .align-loupe-x, .align-loupe-y { position: absolute; background: rgba(29, 78, 216, 0.65); }
  .align-loupe-x { left: 50%; top: 50%; width: 18px; height: 1px; margin-left: -9px; }
  .align-loupe-y { left: 50%; top: 50%; width: 1px; height: 18px; margin-top: -9px; }
  .name-row { display: grid; grid-template-columns: auto minmax(0, 1fr); align-items: center; gap: 8px; }
  .name-row input {
    min-height: 34px; border: 1px solid var(--line); border-radius: 9px; padding: 0 10px; background: #fff;
    font: inherit; font-size: 14px;
  }
  .type-chips { display: flex; flex-wrap: nowrap; gap: 5px; overflow-x: auto; padding-bottom: 2px; }
  .type-chips .tool { min-height: 32px; padding: 0 10px; font-size: 12.5px; flex: 0 0 auto; white-space: nowrap; }
  .h-row { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
  .h-row .muted { font-size: 12px; }
  .stepper { display: flex; align-items: center; gap: 4px; }
  .h-val { min-width: 62px; text-align: center; font-weight: 700; font-size: 14px; }
  .h-input {
    width: 46px; min-height: 34px; border: 1px solid var(--line); border-radius: 9px; text-align: center;
    padding: 0 2px; font: inherit; font-size: 14px;
  }
  .stepper .zbtn { width: 34px; height: 34px; }
  .s4-panel .review-actions { gap: 6px; }
  .s4-panel .review-actions .btn { min-height: 38px; padding: 0 10px; font-size: 13px; }
  .plan-wrap svg circle.t4, .plan-wrap svg polygon.t4 {
    fill: var(--c); fill-opacity: 0.22; stroke: var(--c); stroke-width: 2; vector-effect: non-scaling-stroke;
  }
  .plan-wrap svg circle.t4.inner { fill: none; stroke-dasharray: 2 3; opacity: 0.8; }
  .plan-wrap svg circle.t4.sel, .plan-wrap svg polygon.t4.sel {
    stroke: #1d4ed8; stroke-width: 3.5; fill-opacity: 0.34;
  }
  .obj-link.cur { background: rgba(47, 93, 58, 0.12); }
  .stat-warn { color: var(--warn); }
  .s4-hint { margin: 8px 4px 0; font-size: 13px; }
  .icon-btn:disabled { opacity: 0.45; cursor: default; }
  .s4-empty { display: grid; gap: 8px; justify-items: start; margin-top: 8px; }
  .s4-empty .btn { min-height: 44px; padding: 0 14px; font-size: 14px; }
  .screen { padding-bottom: 40px; }
  .legend { display: flex; flex-wrap: wrap; gap: 6px 12px; margin: 10px 0 4px; font-size: 12px; color: var(--muted); }
  .lg-item { display: inline-flex; align-items: center; gap: 5px; }
  .lg-item i { width: 10px; height: 10px; border-radius: 3px; display: inline-block; }
  @media (min-width: 900px) {
    .split {
      display: grid; grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
      gap: 16px; align-items: start; grid-auto-flow: dense;
    }
    .split > * { grid-column: 2; min-width: 0; }
    .split > .plan-wrap { grid-column: 1; grid-row: 1 / span 12; align-self: start; }
    .s4-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
    .s5-grid { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 16px; align-items: start; }
    .s4-side { display: grid; gap: 12px; }
    .s4-table { display: block; }
    .s4-panel { position: static; max-height: none; box-shadow: none; margin: 0; }
  }
  .obj-list { list-style: none; padding: 0; margin: 10px 0 0; display: grid; gap: 4px; max-height: 280px; overflow-y: auto; }
  .obj-link {
    display: grid; grid-template-columns: 44px 1fr auto; gap: 8px; align-items: center; width: 100%;
    min-height: 44px; padding: 0 6px; border: 0; border-radius: 8px; background: transparent;
    font: inherit; color: var(--ink); text-align: left; cursor: pointer;
  }
  .obj-link:active { background: rgba(47, 93, 58, 0.08); }
  .obj-num { font-weight: 700; }
  .review-actions { display: flex; flex-wrap: wrap; gap: 8px; }
  .review-actions .btn { flex: 1 1 auto; min-width: 0; min-height: 44px; padding: 0 12px; white-space: nowrap; }
  .plan-wrap svg rect.box-sel {
    fill: rgba(47, 93, 58, 0.12); stroke: var(--accent); stroke-width: 3;
    stroke-dasharray: 10 8; vector-effect: non-scaling-stroke; pointer-events: none;
  }
  .plan-wrap svg rect.review-ring {
    fill: none; stroke: #e07a1f; stroke-width: 5; stroke-dasharray: 16 10;
    vector-effect: non-scaling-stroke; pointer-events: none;
  }
  .btn.danger { color: var(--danger); }
  .btn.small { min-height: 44px; padding: 0 14px; font-size: 14px; }
  .card.notice .act { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
</style>
