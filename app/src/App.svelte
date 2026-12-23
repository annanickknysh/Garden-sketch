<script lang="ts">
  import { onMount } from "svelte";
  import { parseRoute, reload, store, openProject, type Route } from "./lib/state.svelte";
  import { toasts } from "./lib/toast.svelte";
  import Plans from "./routes/Plans.svelte";
  import PlanView from "./routes/PlanView.svelte";
  import About from "./routes/About.svelte";

  let route = $state<Route>(parseRoute());

  async function sync() {
    route = parseRoute();
    window.scrollTo(0, 0);
    if (route.name === "plan" && route.id) await openProject(route.id);
  }

  onMount(() => {
    reload().then(sync);
    const onHash = () => void sync();
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  });
</script>

{#if !store.ready}
  <div class="boot">Загружаю…</div>
{:else if route.name === "about"}
  <About />
{:else if route.name === "plan" && route.id}
  <PlanView id={route.id} step={route.step ?? 1} />
{:else}
  <Plans />
{/if}

<div class="toasts" aria-live="polite">
  {#each toasts.items as t (t.id)}
    <div class="toast">{t.text}</div>
  {/each}
</div>
