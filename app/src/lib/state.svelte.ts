import { allProjects, getProject, isQuotaError, putProject, type Project } from "./db";

export const store = $state({
  ready: false,
  projects: [] as Project[],
  current: null as Project | null,
});

export interface Route {
  name: "plans" | "plan" | "about";
  id?: string;
  step?: number;
}

export function parseRoute(): Route {
  const h = location.hash.replace(/^#\/?/, "");
  const parts = h.split("/").filter(Boolean);
  if (parts[0] === "about") return { name: "about" };
  if (parts[0] === "plan" && parts[1]) {
    const step = Number(parts[3]);
    return { name: "plan", id: parts[1], step: Number.isFinite(step) && step > 0 ? step : 1 };
  }
  return { name: "plans" };
}

export function go(hash: string): void {
  location.hash = hash;
}

export async function reload(): Promise<void> {
  store.projects = await allProjects();
  store.ready = true;
}

export async function openProject(id: string): Promise<Project | null> {
  const p = await getProject(id);
  store.current = p ?? null;
  return store.current;
}

export function newId(): string {
  return crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
}

const CELL_KEY = "garden-sketch:cell-meters";

/** Т-2.1: последний размер клетки запоминается между планами */
function savedCell(): number {
  try {
    const v = Number(localStorage.getItem(CELL_KEY));
    if (Number.isFinite(v) && v >= 0.5 && v <= 10) return v;
  } catch {
    /* приватный режим */
  }
  return 2;
}

function saveCell(v: number) {
  try {
    localStorage.setItem(CELL_KEY, String(v));
  } catch {
    /* приватный режим */
  }
}

export async function createProject(name: string): Promise<Project> {
  const now = new Date().toISOString();
  const p: Project = {
    id: newId(),
    name,
    step: 1,
    rasters: [],
    cellMeters: savedCell(),
    northDeg: 0,
    grid: null,
    scale: null,
    objects: null,
    createdAt: now,
    updatedAt: now,
  };
  await putProject(p);
  await reload();
  return p;
}

/** У-9: хранилище устройства заполнено — показываем предупреждение вместо падения */
export const storage = $state({ full: false });

export function dismissStorageFull() {
  storage.full = false;
}

export async function saveCurrent(patch: Partial<Project>): Promise<void> {
  if (!store.current) return;
  if (patch.cellMeters != null) saveCell(patch.cellMeters);
  const next: Project = { ...store.current, ...patch, updatedAt: new Date().toISOString() };
  try {
    await putProject(next);
  } catch (e) {
    if (isQuotaError(e)) {
      storage.full = true;
      return;
    }
    throw e;
  }
  store.current = next;
  await reload();
}
