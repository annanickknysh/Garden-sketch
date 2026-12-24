import {
  detectBlackRings,
  detectBuildings,
  detectOpenRings,
  detectPaths,
  detectRings,
  detectWater,
  groupConcentric,
} from "@garden-sketch/core";

const ctx = self as unknown as {
  onmessage: ((e: MessageEvent) => void) | null;
  postMessage: (m: unknown) => void;
};

ctx.onmessage = (ev: MessageEvent) => {
  const { id, width, height, data, mpp } = ev.data as {
    id: number;
    width: number;
    height: number;
    data: Uint8ClampedArray;
    mpp: number;
  };
  const img = { width, height, data };
  const found = detectRings(img);
  const result = {
    found,
    groups: groupConcentric(found),
    open: detectOpenRings(img),
    black: detectBlackRings(img),
    water: detectWater(img),
    paths: detectPaths(img),
    buildings: detectBuildings(img, { mpp }),
  };
  ctx.postMessage({ id, result });
};
