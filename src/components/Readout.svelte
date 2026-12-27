<script lang="ts">
  import { formatOneIn } from '../lib/format';
  import type { Lab } from '../lib/lab.svelte';
  import MarkerIcon from './MarkerIcon.svelte';

  let { lab }: { lab: Lab } = $props();

  /** The result next to the controls, for screens where the charts are further down. */
  const rows = $derived(
    lab.visible.map((d) => {
      const e = lab.estimate(lab.state.ebN0Db, d.kind);
      const errors = e?.errors[0] ?? 0;
      let result = 'waiting';
      if (e && e.bits > 0) result = errors > 0 ? formatOneIn(errors / e.bits) : 'no error seen';
      return { ...d, result };
    }),
  );
</script>

<div class="readout">
  <p>User 1 is misread</p>
  <dl>
    {#each rows as row (row.kind)}
      <div>
        <dt><MarkerIcon marker={row.marker} color={row.color} />{row.name}</dt>
        <dd>{row.result}</dd>
      </div>
    {/each}
  </dl>
</div>

<style>
  .readout {
    padding: 0.7rem 0.9rem;
    border: 1px solid var(--line);
    border-radius: 6px;
  }
  p {
    color: var(--ink-soft);
  }
  dl {
    margin: 0;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
  }
  dt {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
  dd {
    margin: 0;
    font-weight: 700;
  }
  @media (min-width: 60rem) {
    .readout {
      display: none;
    }
  }
</style>
