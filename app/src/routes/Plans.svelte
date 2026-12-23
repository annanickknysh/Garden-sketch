<script lang="ts">
  import { store, createProject, go } from "../lib/state.svelte";

  let busy = $state(false);

  async function newPlan() {
    if (busy) return;
    busy = true;
    try {
      const max = store.projects.reduce((m, p) => {
        const n = Number(p.name.match(/^Участок (\d+)$/)?.[1] ?? 0);
        return Math.max(m, n);
      }, 0);
      const p = await createProject(`Участок ${max + 1}`);
      go(`#/plan/${p.id}/step/1`);
    } finally {
      busy = false;
    }
  }
</script>

<div class="screen">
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
    <h2 class="section">Планы</h2>
    <div class="list">
      {#each store.projects as p (p.id)}
        <a class="card plan" href={`#/plan/${p.id}/step/${p.step}`}>
          <div class="thumb" aria-hidden="true">
            {#if p.rasters[0]}
              <img src={p.rasters[0].dataUrl} alt="" />
            {:else}
              <span>План</span>
            {/if}
          </div>
          <div class="meta">
            <strong>{p.name}</strong>
            <span class="muted">Шаг {p.step} из 7{p.step === 4 && p.step < 7 ? "" : ""}</span>
          </div>
        </a>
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
  .plan { display: flex; gap: 14px; align-items: center; text-decoration: none; color: inherit; }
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
