<script lang="ts">
  import { go, saveCurrent, store } from "../lib/state.svelte";
  import { toast } from "../lib/toast.svelte";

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
      await saveCurrent({ rasters });
      toast(kind === "plants" ? "Снимок растений добавлен" : "Снимок зданий и дорожек добавлен");
    } catch (err) {
      toast("Не удалось прочитать файл");
      console.error(err);
    } finally {
      busy = false;
      input.value = "";
    }
  }

  async function next() {
    await saveCurrent({ step: Math.min(7, step + 1) });
    go(`#/plan/${id}/step/${Math.min(7, step + 1)}`);
  }

  function back() {
    if (step > 1) go(`#/plan/${id}/step/${step - 1}`);
    else go("#/");
  }

  const plants = $derived(project?.rasters.find((r) => r.kind === "plants"));
  const other = $derived(project?.rasters.find((r) => r.kind === "other"));
</script>

<div class="screen">
  <header class="head">
    <button class="icon-btn" aria-label="Назад" onclick={back}>‹</button>
    <div class="titles">
      <span class="muted">Шаг {step} из 7</span>
      <h1>{titles[step] ?? ""}</h1>
    </div>
    <button class="icon-btn" aria-label="Инструкция">?</button>
  </header>

  <div class="progress" aria-hidden="true">
    {#each Array(7) as _, i}
      <span class={i < step ? "on" : ""}></span>
    {/each}
  </div>

  {#if !project}
    <p class="muted">План не найден.</p>
  {:else if step === 1}
    <p class="lead">{project.name}</p>

    <label class="card slot">
      <span class="slot-title">Растения</span>
      <span class="muted">Скриншот Procreate с сеткой, только контуры растений</span>
      {#if plants}
        <img src={plants.dataUrl} alt="Снимок растений" />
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
        <span class="change">Заменить снимок</span>
      {:else}
        <span class="add">＋ Добавить снимок</span>
      {/if}
      <input type="file" accept="image/png,image/jpeg" onchange={(e) => pick(e, "other")} disabled={busy} />
    </label>

    <details class="how card">
      <summary>Как снять план в Procreate</summary>
      <ol>
        <li>«Действия» → «Холст»: включите направляющую с сеткой.</li>
        <li>Оставьте видимыми только контуры растений. Слои с веточками и иголками скройте.</li>
        <li>Приблизьте нужный участок. Мелкие цветы снимайте крупнее.</li>
        <li>Коснитесь холста четырьмя пальцами, чтобы скрыть панели, и сделайте скриншот.</li>
        <li>Не сдвигая холст, включите здания и дорожки, скройте растения и снимите ещё раз.</li>
      </ol>
    </details>
  {:else}
    <div class="card soon">
      <h2>Шаг {step} — впереди</h2>
      <p class="muted">
        Каркас приложения готов, шаги 2–7 добавляются следующими частями разработки.
        Сейчас работает загрузка снимков и сохранение плана на устройстве.
      </p>
    </div>
  {/if}
</div>

<div class="bottom-bar">
  <button class="btn primary block" onclick={next} disabled={step === 1 && !plants}>{step === 7 ? "Готово" : "Дальше"}</button>
</div>

<style>
  .head { display: flex; align-items: center; gap: 8px; }
  .titles { flex: 1; display: grid; gap: 2px; }
  .titles h1 { font-size: 22px; }
  .icon-btn {
    width: 44px; height: 44px; flex: none;
    border-radius: 50%; border: 1px solid var(--line); background: var(--surface);
    font-size: 20px; line-height: 1; cursor: pointer; color: var(--ink);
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
</style>
