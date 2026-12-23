<script lang="ts">
  import { go } from "../lib/state.svelte";
  import { toast } from "../lib/toast.svelte";

  let busy = $state(false);

  async function checkUpdates() {
    if (busy) return;
    busy = true;
    const svc = navigator.serviceWorker;
    try {
      const reg = await svc?.getRegistration?.();
      if (!reg) {
        location.reload();
        return;
      }
      const prevActive = reg.active;
      let reloaded = false;
      const reload = () => {
        if (reloaded) return;
        reloaded = true;
        location.reload();
      };
      const onCtrl = () => reload();
      svc.addEventListener("controllerchange", onCtrl);

      toast("Проверяю…");
      try {
        await reg.update();
      } catch {
        svc.removeEventListener("controllerchange", onCtrl);
        toast("Не удалось проверить — нет интернета?");
        return;
      }

      // новый воркер ещё устанавливается или ждёт
      const incoming = reg.installing || reg.waiting;
      if (incoming) {
        toast("Загружаю новую версию…");
        if (incoming.state === "activated") {
          reload();
          return;
        }
        incoming.addEventListener("statechange", () => {
          if (incoming.state === "activated") reload();
        });
        try {
          reg.waiting?.postMessage({ type: "SKIP_WAITING" });
        } catch {
          /* воркер уже перешёл дальше */
        }
        // страховка: если новый воркер уже активен, но событие не пришло
        setTimeout(() => {
          if (reg.active && reg.active !== prevActive) reload();
        }, 1200);
        return;
      }

      // worker с skipWaiting мог активироваться прямо во время update(): тогда
      // active уже другой, а страница всё ещё старая — перезагружаем
      if (reg.active && reg.active !== prevActive) {
        toast("Загружаю новую версию…");
        reload();
        return;
      }

      svc.removeEventListener("controllerchange", onCtrl);
      toast("У вас последняя версия");
    } finally {
      busy = false;
    }
  }
</script>

<div class="screen">
  <header class="head">
    <button class="icon-btn" aria-label="Назад" onclick={() => go("#/")}>‹</button>
    <div class="titles">
      <span class="muted">Скетч сада</span>
      <h1>О приложении</h1>
    </div>
  </header>

  <div class="card about">
    <div class="row">
      <strong>Скетч сада</strong>
      <span class="muted">версия {__APP_VERSION__}</span>
    </div>
    <p class="muted">
      Сборка {__APP_BUILD__} · {__APP_BUILD_DATE__}
    </p>
    <p>
      План посадок из скриншота Procreate: распознавание, типы и высоты, объёмы и скетч в
      перспективе. Фото и данные хранятся только на устройстве, приложение работает офлайн.
    </p>
    <button class="btn" onclick={checkUpdates} disabled={busy}>Обновить</button>
    <p class="muted small">
      Кнопка проверяет, нет ли новой версии на сервере. Если она есть — приложение загрузит её и
      перезагрузится. Если нет — покажет «У вас последняя версия».
    </p>
  </div>
</div>

<style>
  .head { display: flex; align-items: center; gap: 8px; margin-bottom: 18px; }
  .titles { flex: 1; display: grid; gap: 2px; }
  .titles h1 { font-size: 22px; }
  .icon-btn {
    width: 44px; height: 44px; flex: none;
    border-radius: 50%; border: 1px solid var(--line); background: var(--surface);
    font-size: 20px; line-height: 1; font-weight: 600; cursor: pointer; color: var(--accent);
    display: grid; place-items: center; padding: 0;
  }
  .about { display: grid; gap: 12px; }
  .row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; }
  .small { font-size: 12px; }
</style>
