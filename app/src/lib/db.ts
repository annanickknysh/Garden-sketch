/**
 * Хранилище на IndexedDB: проекты (планы) и их снимки.
 * Без внешних зависимостей.
 */

export interface Raster {
  kind: "plants" | "other";
  /** dataURL снимка */
  dataUrl: string;
  width: number;
  height: number;
}

export interface GridInfo {
  kind: "plants" | "other";
  cellPx: number;
  cellX: number;
  cellY: number;
  offsetX: number;
  offsetY: number;
  linesX: number[];
  linesY: number[];
  confidence: number;
}

/** Совмещение второго снимка с снимком растений: x1 = (x2 - ax2) * k + ax1 */
export interface RasterAlign {
  /** масштаб: пикселей снимка растений на пиксель второго снимка */
  k: number;
  /** общая точка на снимке растений, px */
  ax1: number;
  ay1: number;
  /** та же точка на втором снимке, px */
  ax2: number;
  ay2: number;
}

/** Масштаб по двум точкам, когда сетки нет */
export interface ScaleInfo {
  /** метров на пиксель снимка */
  mpp: number;
  /** известное расстояние между точками, метры */
  distM: number;
  ax: number;
  ay: number;
  bx: number;
  by: number;
}

export type ObjectType =
  | "bush"
  | "tree"
  | "conifer"
  | "perennial"
  | "grass"
  | "tub"
  | "pond"
  | "path"
  | "building"
  | "other";

export interface PlanObject {
  id: string;
  kind: "plant" | "pond" | "path" | "contour" | "building";
  /** тип объекта для шага 4 */
  type?: ObjectType;
  /** выбранный рисунок библиотеки (Б-4, Б-5); без него — рисунок типа по умолчанию */
  drawingId?: string;
  /** название, например «Смородина» */
  name?: string;
  /** высота взрослого, метры */
  heightM?: number;
  /** высота «сейчас» для растений с двумя кольцами */
  heightNowM?: number;
  heightConfirmed?: boolean;
  heightNowConfirmed?: boolean;
  /** центр и диаметр в пикселях снимка */
  cxPx: number;
  cyPx: number;
  diameterPx: number;
  /** внутренний круг («сейчас»), если найден «круг в круге» */
  innerDiameterPx?: number;
  /** центр и диаметр в метрах от левого верхнего угла сетки */
  cxM: number;
  cyM: number;
  diameterM: number;
  innerDiameterM?: number;
  /** контур (пруд, дорожка) в пикселях и в метрах */
  polygonPx?: { x: number; y: number }[];
  polygonM?: { x: number; y: number }[];
  widthPx?: number;
  widthM?: number;
  areaM2?: number;
  /** осевая линия дорожки (ручная правка), пиксели и метры */
  linePx?: { x: number; y: number }[];
  lineM?: { x: number; y: number }[];
  /** исправлено вручную: повторное распознавание такое не перезаписывает */
  manual?: boolean;
  /** на новом рисунке кольцо другого размера: сохранён прежний, новый ждёт решения (м) */
  otherSizeM?: number;
  confidence: number;
}

/** Точка на плане, метры от начала сетки (x — вправо, y — вниз) */
export interface ViewPoint {
  x: number;
  y: number;
}

export interface ViewConfig {
  /** точка «от» (глаз), метры */
  from: ViewPoint;
  /** точка «к» (цель), метры */
  to: ViewPoint;
  /** глубина отрисовки, метры (5…60) */
  depthM: number;
  /** возраст посадок: сейчас или взрослые */
  age: "now" | "adult";
  /** как задаются точки */
  mode?: "objects" | "meters" | "compass";
  /** объекты-привязки */
  fromObjId?: string;
  toObjId?: string;
  /** отступ глаза от края объекта, метры */
  offsetM?: number;
  /** направление, если mode === "compass" */
  compass?: "S>N" | "N>S" | "W>E" | "E>W";
  /** шаг 6: высота глаз, м (0,5…10) */
  eyeH?: number;
  /** шаг 6: угол обзора, градусы (30…90) */
  fov?: number;
  /** шаг 6: объекты, скрытые только в этом виде */
  hidden?: string[];
}

/** Слепок плана перед загрузкой нового рисунка (Т-9.8) */
export interface PlanSnapshot {
  objects: PlanObject[];
  rasters: Raster[];
  grid?: GridInfo | null;
  otherGrid?: GridInfo | null;
  align?: RasterAlign | null;
  scale?: ScaleInfo | null;
  cellMeters: number;
}

/** Итог загрузки нового рисунка (Т-9.4…9.6) */
export interface ImportSummary {
  /** узнано старых объектов */
  recognized: number;
  /** сколько новых объектов */
  fresh: number;
  /** id новых — проверка идёт только по ним */
  newIds: string[];
  /** id старых, которых нет на рисунке в кадре — ждут решения */
  missingIds: string[];
  /** id объектов с другим размером кольца */
  diffIds: string[];
  date: string;
}

export interface SavedView {
  id: string;
  name: string;
  cfg: ViewConfig;
  /** отпечаток плана, для которого сделан скетч */
  sig: string;
  createdAt: number;
  updatedAt: number;
}

export interface Project {
  id: string;
  name: string;
  /** последний открытый шаг, 1…7 */
  step: number;
  rasters: Raster[];
  /** размер клетки сетки в метрах */
  cellMeters: number;
  /** поворот севера, градусы; 0 — вверху */
  northDeg: number;
  /** найденная сетка снимка */
  grid?: GridInfo | null;
  /** сетка второго снимка (для совмещения) */
  otherGrid?: GridInfo | null;
  /** как второй снимок переводится в координаты снимка растений */
  align?: RasterAlign | null;
  /** масштаб по двум точкам, если сетки нет */
  scale?: ScaleInfo | null;
  /** распознанные объекты */
  objects?: PlanObject[] | null;
  /** шаг 5: откуда смотрим */
  view?: ViewConfig | null;
  /** шаг 7: виды плана (скетчи) */
  views?: SavedView[] | null;
  /** новый рисунок: слепок предыдущей версии плана и итог загрузки */
  prevPlan?: PlanSnapshot | null;
  lastImport?: ImportSummary | null;
  createdAt: string;
  updatedAt: string;
}

export interface NameRecord {
  name: string;
  type: ObjectType;
  heightM: number;
  /** выбранный рисунок запоминается для названия (Б-4) */
  drawingId?: string;
  updatedAt: string;
}

const DB_NAME = "garden-sketch";
const DB_VERSION = 3;
let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains("projects")) {
        db.createObjectStore("projects", { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains("names")) {
        db.createObjectStore("names", { keyPath: "name" });
      }
      if (!db.objectStoreNames.contains("sketches")) {
        db.createObjectStore("sketches", { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
  return dbPromise;
}

function request<T>(req: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function allProjects(): Promise<Project[]> {
  const db = await openDb();
  const list = await request(db.transaction("projects").objectStore("projects").getAll());
  return (list as Project[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function getProject(id: string): Promise<Project | undefined> {
  const db = await openDb();
  return (await request(db.transaction("projects").objectStore("projects").get(id))) as
    | Project
    | undefined;
}

/** Заполненное хранилище (У-9): квота браузера кончилась */
export function isQuotaError(e: unknown): boolean {
  const err = e as { name?: string; message?: string } | null;
  return (
    err?.name === "QuotaExceededError" ||
    err?.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    (typeof err?.message === "string" && /quota/i.test(err.message))
  );
}

export async function putProject(project: Project): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("projects", "readwrite");
  // Копия через JSON, чтобы не протащить реактивные прокси Svelte в structured clone.
  tx.objectStore("projects").put(JSON.parse(JSON.stringify(project)));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("aborted"));
  });
}

export async function deleteProject(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("projects", "readwrite");
  tx.objectStore("projects").delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function allNames(): Promise<NameRecord[]> {
  const db = await openDb();
  const list = await request(db.transaction("names").objectStore("names").getAll());
  return (list as NameRecord[]).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function putName(rec: NameRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("names", "readwrite");
  tx.objectStore("names").put(JSON.parse(JSON.stringify(rec)));
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}


/** Сохранённый скетч (PNG) как сущность плана: один файл на вид */
export interface SketchRecord {
  id: string;
  projectId: string;
  viewId: string;
  name: string;
  png: Blob;
  width: number;
  height: number;
  bytes: number;
  createdAt: string;
}

export async function getSketch(id: string): Promise<SketchRecord | undefined> {
  const db = await openDb();
  return (await request(db.transaction("sketches").objectStore("sketches").get(id))) as
    | SketchRecord
    | undefined;
}

export async function allSketches(): Promise<SketchRecord[]> {
  const db = await openDb();
  const list = await request(db.transaction("sketches").objectStore("sketches").getAll());
  return list as SketchRecord[];
}

export async function putSketch(rec: SketchRecord): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("sketches", "readwrite");
  tx.objectStore("sketches").put(rec);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error ?? new Error("aborted"));
  });
}

export async function deleteSketch(id: string): Promise<void> {
  const db = await openDb();
  const tx = db.transaction("sketches", "readwrite");
  tx.objectStore("sketches").delete(id);
  await new Promise<void>((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
