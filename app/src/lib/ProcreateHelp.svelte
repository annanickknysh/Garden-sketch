<script lang="ts">
  import { procreateHelp } from "./help";

  let { focus = null }: { focus?: number | null } = $props();
  const base = `${import.meta.env.BASE_URL}help/`;
</script>

<ol class="phelp">
  {#each procreateHelp as it, i (it.title)}
    <li class={focus === i ? "focus" : ""}>
      <img src={`${base}${it.img}`} alt={it.title} loading="lazy" />
      <div>
        <strong>{it.title}</strong>
        <p>{it.text}</p>
      </div>
    </li>
  {/each}
</ol>

<style>
  .phelp { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
  .phelp li {
    display: grid; grid-template-columns: 84px minmax(0, 1fr); gap: 10px; align-items: start;
    padding: 6px; border-radius: 12px; border: 1px solid transparent;
  }
  .phelp li.focus { border-color: var(--accent); background: var(--accent-soft); }
  .phelp img { width: 84px; height: 84px; object-fit: cover; border-radius: 9px; display: block; border: 1px solid var(--line); }
  .phelp p { margin: 4px 0 0; font-size: 14px; color: var(--ink); }
  .phelp strong { font-size: 14px; }
</style>
