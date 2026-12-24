import { putProject, type Project, type Raster } from "./db";
import { makeZip, readZip } from "./zip";

const BACKUP_KEY = "garden-sketch:last-backup";
const MONTH_MS = 30 * 24 * 60 * 60 * 1000;

function dataUrlToBytes(dataUrl: string): { bytes: Uint8Array; mime: string } {
  const [head, b64] = dataUrl.split(",");
  const mime = /data:([^;]+)/.exec(head ?? "")?.[1] ?? "image/png";
  const bin = atob(b64 ?? "");
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return { bytes: out, mime };
}

function bytesToDataUrl(bytes: Uint8Array, mime: string): string {
  let bin = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return `data:${mime};base64,${btoa(bin)}`;
}

const extFor = (mime: string) => (mime === "image/jpeg" ? "jpg" : "png");

export function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function safeFileName(name: string): string {
  return name.replace(/[^\p{L}\p{N}_-]+/gu, "-").replace(/^-+|-+$/g, "") || "план";
}

/** План → .zip: project.json + снимки (PNG/JPG). */
export async function exportPlanZip(project: Project): Promise<Blob> {
  const copy = JSON.parse(JSON.stringify({ ...project, prevPlan: null, lastImport: null })) as Project;
  const entries: { name: string; data: Uint8Array }[] = [];
  const rasters: unknown[] = [];
  (copy.rasters ?? []).forEach((r, i) => {
    const { bytes, mime } = dataUrlToBytes(r.dataUrl);
    const file = `rasters/${r.kind}${i > 1 ? `-${i}` : ""}.${extFor(mime)}`;
    entries.push({ name: file, data: bytes });
    rasters.push({ kind: r.kind, width: r.width, height: r.height, file, mime });
  });
  copy.rasters = [];
  const json = JSON.stringify(
    {
      format: "garden-sketch",
      version: 1,
      exportedAt: new Date().toISOString(),
      project: { ...copy, rasters },
    },
    null,
    1,
  );
  entries.unshift({ name: "project.json", data: new TextEncoder().encode(json) });
  return makeZip(entries);
}

/** .zip → новый план в хранилище (новый id, прежние имена/типы/виды сохраняются). */
export async function importPlanZip(file: File): Promise<Project> {
  const entries = await readZip(await file.arrayBuffer());
  const pj = entries.find((e) => e.name === "project.json");
  if (!pj) throw new Error("В файле нет project.json");
  const parsed = JSON.parse(new TextDecoder().decode(pj.data)) as {
    format?: string;
    project?: Omit<Project, "rasters"> & {
      rasters: (Omit<Raster, "dataUrl"> & { file: string; mime?: string })[];
    };
  };
  if (parsed.format !== "garden-sketch" || !parsed.project) throw new Error("Это не копия плана");
  const src = parsed.project;
  const rasters: Raster[] = [];
  for (const r of src.rasters ?? []) {
    const ent = entries.find((e) => e.name === r.file);
    if (!ent) throw new Error(`В файле нет снимка ${r.file}`);
    rasters.push({
      kind: r.kind,
      width: r.width,
      height: r.height,
      dataUrl: bytesToDataUrl(ent.data, r.mime ?? "image/png"),
    });
  }
  const now = new Date().toISOString();
  const np: Project = {
    ...src,
    id: crypto.randomUUID(),
    name: src.name || "План",
    rasters,
    prevPlan: null,
    lastImport: null,
    createdAt: now,
    updatedAt: now,
  };
  await putProject(np);
  return np;
}

export function markBackup(): void {
  try {
    localStorage.setItem(BACKUP_KEY, new Date().toISOString());
  } catch {
    /* приватный режим — не страшно */
  }
}

export function lastBackupAt(): string | null {
  try {
    return localStorage.getItem(BACKUP_KEY);
  } catch {
    return null;
  }
}

/** Пора напомнить о копии: копии не было или прошло больше 30 дней. */
export function backupDue(): boolean {
  const t = lastBackupAt();
  if (!t) return true;
  return Date.now() - Date.parse(t) > MONTH_MS;
}
