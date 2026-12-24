/**
 * Распознавание в веб-воркере (Н-2): тяжёлые функции ядра (кольца, пруды,
 * дорожки, здания) не блокируют экран. Пиксели передаются копией, обратно —
 * только компактные результаты. Если воркер недоступен, считаем на месте.
 */
import {
  detectBlackRings,
  detectBuildings,
  detectOpenRings,
  detectPaths,
  detectRings,
  detectWater,
  groupConcentric,
} from "@garden-sketch/core";

export interface DetectResult {
  found: ReturnType<typeof detectRings>;
  groups: ReturnType<typeof groupConcentric>;
  open: ReturnType<typeof detectOpenRings>;
  black: ReturnType<typeof detectBlackRings>;
  water: ReturnType<typeof detectWater>;
  paths: ReturnType<typeof detectPaths>;
  buildings: ReturnType<typeof detectBuildings>;
}

export interface RasterPixels {
  width: number;
  height: number;
  data: Uint8ClampedArray;
}

function detectSync(img: RasterPixels, mpp: number): DetectResult {
  const found = detectRings(img);
  return {
    found,
    groups: groupConcentric(found),
    open: detectOpenRings(img),
    black: detectBlackRings(img),
    water: detectWater(img),
    paths: detectPaths(img),
    buildings: detectBuildings(img, { mpp }),
  };
}

let worker: Worker | null = null;
let seq = 0;
const waiters = new Map<number, { resolve: (r: DetectResult) => void; img: RasterPixels; mpp: number }>();

function getWorker(): Worker {
  if (worker) return worker;
  const w = new Worker(new URL("./recognize.worker.ts", import.meta.url), { type: "module" });
  w.onmessage = (e: MessageEvent) => {
    const { id, result } = e.data as { id: number; result: DetectResult };
    const wtr = waiters.get(id);
    if (!wtr) return;
    waiters.delete(id);
    wtr.resolve(result);
  };
  w.onerror = () => {
    // воркер сломался — считаем оставшиеся запросы на месте
    worker = null;
    for (const [id, wtr] of waiters) {
      waiters.delete(id);
      wtr.resolve(detectSync(wtr.img, wtr.mpp));
    }
    w.terminate();
  };
  worker = w;
  return w;
}

export function detectRaster(img: RasterPixels, mpp: number): Promise<DetectResult> {
  if (typeof Worker === "undefined") return Promise.resolve(detectSync(img, mpp));
  return new Promise((resolve) => {
    const id = ++seq;
    waiters.set(id, { resolve, img, mpp });
    try {
      getWorker().postMessage({ id, width: img.width, height: img.height, data: img.data, mpp });
    } catch {
      waiters.delete(id);
      resolve(detectSync(img, mpp));
    }
  });
}
