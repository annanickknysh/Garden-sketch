<script lang="ts">
  import type { Raster } from "./db";

  let {
    raster,
    onCancel,
    onApply,
  }: {
    raster: Raster;
    onCancel: () => void;
    onApply: (dataUrl: string, width: number, height: number) => void | Promise<void>;
  } = $props();

  let x0 = $state(0);
  let y0 = $state(0);
  let x1 = $state(1);
  let y1 = $state(1);
  let drag = $state<number | null>(null);
  let box: HTMLDivElement | undefined = $state(undefined);
  let busy = $state(false);

  const MIN = 0.04;

  function start(i: number, e: PointerEvent) {
    e.preventDefault();
    drag = i;
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
  }

  function move(e: PointerEvent) {
    if (drag == null || !box) return;
    const r = box.getBoundingClientRect();
    const fx = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
    const fy = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height));
    if (drag === 0) {
      x0 = Math.min(fx, x1 - MIN);
      y0 = Math.min(fy, y1 - MIN);
    } else if (drag === 1) {
      x1 = Math.max(fx, x0 + MIN);
      y0 = Math.min(fy, y1 - MIN);
    } else if (drag === 2) {
      x1 = Math.max(fx, x0 + MIN);
      y1 = Math.max(fy, y0 + MIN);
    } else {
      x0 = Math.min(fx, x1 - MIN);
      y1 = Math.max(fy, y0 + MIN);
    }
  }

  function end() {
    drag = null;
  }

  async function apply() {
    if (busy) return;
    busy = true;
    try {
      const img = new Image();
      img.src = raster.dataUrl;
      await img.decode();
      const sx = Math.round(x0 * raster.width);
      const sy = Math.round(y0 * raster.height);
      const sw = Math.max(8, Math.round((x1 - x0) * raster.width));
      const sh = Math.max(8, Math.round((y1 - y0) * raster.height));
      const canvas = document.createElement("canvas");
      canvas.width = sw;
      canvas.height = sh;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("canvas");
      ctx.drawImage(img, sx, sy, sw, sh, 0, 0, sw, sh);
      await onApply(canvas.toDataURL("image/png"), sw, sh);
    } finally {
      busy = false;
    }
  }
</script>

<svelte:window onpointermove={move} onpointerup={end} onpointercancel={end} />

<button class="crop-backdrop" aria-label="Отменить обрезку" onclick={onCancel}></button>
<div class="crop-dialog" role="dialog" aria-modal="true" aria-label="Обрезка снимка">
  <strong>Обрежь панели Procreate</strong>
  <p class="muted small">Потяни за углы рамки — оставь только план с сеткой. Размер не меняется, лишние поля отрезаются.</p>
  <div class="crop-box" bind:this={box}>
    <img src={raster.dataUrl} alt="" draggable="false" />
    <div
      class="crop-sel"
      style={`left:${x0 * 100}%;top:${y0 * 100}%;width:${(x1 - x0) * 100}%;height:${(y1 - y0) * 100}%`}
    >
      {#each [[0, 0], [1, 0], [1, 1], [0, 1]] as [cx, cy], i (i)}
        <button
          class="crop-h"
          style={`left:${cx * 100}%;top:${cy * 100}%`}
          aria-label={`Угол ${i + 1}`}
          onpointerdown={(e) => start(i, e)}
        ></button>
      {/each}
    </div>
  </div>
  <div class="row">
    <button class="btn" onclick={onCancel}>Отменить</button>
    <button class="btn primary" onclick={apply} disabled={busy}>Применить</button>
  </div>
</div>

<style>
  .crop-backdrop {
    position: fixed; inset: 0; border: 0; padding: 0; background: rgba(20, 24, 18, 0.45); z-index: 60;
  }
  .crop-dialog {
    position: fixed; left: 0; right: 0; top: 50%; transform: translateY(-50%); margin: 0 auto;
    width: min(92vw, 720px); max-height: 92vh; overflow: auto; z-index: 61; background: var(--bg);
    border-radius: 18px; padding: 14px; display: grid; gap: 10px; box-shadow: 0 12px 40px rgba(0, 0, 0, 0.25);
  }
  .crop-box {
    position: relative; display: inline-block; max-width: 100%; margin: 0 auto;
    touch-action: none; user-select: none;
  }
  .crop-box img { display: block; max-width: 100%; max-height: 62vh; width: auto; height: auto; }
  .crop-sel {
    position: absolute; border: 2px solid var(--accent); box-shadow: 0 0 0 9999px rgba(20, 24, 18, 0.38);
    overflow: visible; pointer-events: none;
  }
  .crop-h {
    position: absolute; width: 34px; height: 34px; border-radius: 50%; border: 2px solid var(--accent);
    background: var(--surface); transform: translate(-50%, -50%); pointer-events: auto; cursor: grab;
    padding: 0; touch-action: none;
  }
  .crop-h::after { content: ""; position: absolute; inset: 12px; border-radius: 50%; background: var(--accent); }
</style>
