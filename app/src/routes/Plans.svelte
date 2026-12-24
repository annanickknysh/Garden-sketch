<script lang="ts">
  import { dismissStorageFull, storageFull, store, createProject, go, reload } from "../lib/state.svelte";
  import type { Project } from "../lib/db";
  import {
    backupDue,
    downloadBlob,
    exportPlanZip,
    importPlanZip,
    markBackup,
    safeFileName,
  } from "../lib/transfer";
  import { toast } from "../lib/toast.svelte";
  import { onMount } from "svelte";

  let busy = $state(false);
  let reminder = $state(false);

  onMount(() => {
    reminder = backupDue();
  });

  async function newPlan() {
    if (busy) return;
    busy = true;
    try {
      const max = store.projects.reduce<number>((m, p) => {
        const n = Number(p.name.match(/^Участок (\d+)$/)?.[1] ?? 0);
        return Math.max(m, n);
      }, 0);
      const p = await createProject(`Участок ${max + 1}`);
      go(`#/plan/${p.id}/step/1`);
    } finally {
      busy = false;
    }
  }

  async function exportOne(p: Project) {
    if (busy) return;
    busy = true;
    try {
      const blob = await exportPlanZip(p);
      downloadBlob(blob, `sketch-${safeFileName(p.name)}.zip`);
      markBackup();
      reminder = false;
      toast("Копия плана сохранена");
    } catch (err) {
      console.error(err);
      toast("Не удалось сохранить копию");
    } finally {
      busy = false;
    }
  }

  async function importZip(e: Event) {
    const input = e.currentTarget as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (!file || busy) return;
    busy = true;
    try {
      const p = await importPlanZip(file);
      await reload();
      toast(`План «${p.name}» открыт из файла`);
      go(`#/plan/${p.id}/step/${p.step || 1}`);
    } catch (err) {
      console.error(err);
      toast("Не удалось открыть файл — это не копия плана?");
    } finally {
      busy = false;
    }
  }
</script>

<div class="screen">
  {#if storageFull}
    <div class="card notice warn storage-full" role="alert">
      <span>Хранилище устройства заполнено — импорт или изменения могли не сохраниться. Освободи место: удали старые планы или лишние снимки.</span>
      <button class="btn small" onclick={dismissStorageFull}>Понятно</button>
    </div>
  {/if}
  <h1>Скетч сада</h1>

  {#if store.projects.length === 0}
    <div class="card empty">
      <h2>Пока нет планов</h2>
      <p class="muted">
        Загрузите скриншот плана из Procreate с сеткой — приложение найдёт растения и постройки,
        построит объёмы и нарисует скетч пером.
      </p>
    </div>
  {:else}
    <div class="plans-head">
      <h2 class="section">Планы</h2>
      <label class="btn small">
        Открыть из .zip
        <input type="file" accept=".zip,application/zip" onchange={importZip} disabled={busy} hidden />
      </label>
    </div>
    {#if reminder}
      <div class="card notice remind">
        <span>
          Давно не сохраняли копию. План можно сохранить в файл .zip и открыть на другом устройстве.
        </span>
        <button class="btn small" onclick={() => store.projects[0] && exportOne(store.projects[0])}
          >Сохранить последний план</button
        >
      </div>
    {/if}
    <div class="list">
      {#each store.projects as p (p.id)}
        <div class="card plan-card">
          <a class="plan" href={`#/plan/${p.id}/step/${p.step}`}>
            <div class="thumb" aria-hidden="true">
              {#if p.rasters[0]}
                <img src={p.rasters[0].dataUrl} alt="" />
              {:else}
                <span>План</span>
              {/if}
            </div>
            <div class="meta">
              <strong>{p.name}</strong>
              <span class="muted">Шаг {p.step} из 7</span>
            </div>
          </a>
          <button class="btn small" onclick={() => exportOne(p)} disabled={busy} aria-label={`Скачать копию плана ${p.name} в .zip`}
            >.zip</button
          >
        </div>
      {/each}
    </div>
  {/if}
  <a class="about-link muted" href="#/about">О приложении · версия {__APP_VERSION__}</a>
</div>

<div class="bottom-bar">
  <button class="btn primary block" onclick={newPlan} disabled={busy}>Новый план</button>
</div>

<style>
  .empty { margin-top: 24px; display: grid; gap: 8px; }
  .section { margin: 24px 0 10px; }
  .list { display: grid; gap: 12px; }
  .plans-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
  .plan-card { display: flex; align-items: center; gap: 8px; }
  .plan { flex: 1; min-width: 0; display: flex; gap: 14px; align-items: center; text-decoration: none; color: inherit; }
  .remind { display: grid; gap: 8px; margin-bottom: 12px; }
  .thumb {
    width: 76px; height: 76px; flex: none;
    border-radius: 12px; background: var(--accent-soft);
    display: grid; place-items: center; overflow: hidden;
    color: var(--accent); font-size: 12px; font-weight: 600;
  }
  .thumb img { width: 100%; height: 100%; object-fit: cover; }
  .meta { display: grid; gap: 4px; }
  .about-link { display: inline-block; margin-top: 22px; text-decoration: none; font-size: 12px; }
  .meta strong { font-size: 16px; }
</style>
