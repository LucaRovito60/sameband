<script lang="ts">
  import { at } from '../core/matrix';
  import type { Lab } from '../lib/lab.svelte';

  let { lab }: { lab: Lab } = $props();

  const users = $derived(Array.from({ length: lab.link.r.rows }, (_, k) => k));
  const showNumbers = $derived(users.length <= 6);

  function background(rho: number): string {
    const pole = rho > 0 ? '--positive' : '--negative';
    return `color-mix(in oklab, var(${pole}) ${Math.round(Math.abs(rho) * 100)}%, var(--neutral))`;
  }
  const format = (rho: number) =>
    rho
      .toFixed(2)
      .replace('-', '−')
      .replace(/^(−?)0\.00$/, '0');
</script>

<div class="scroll">
  <table class={{ dense: !showNumbers }}>
    <caption class="visually-hidden">Correlation between the codes of every pair of users</caption>
    <thead>
      <tr>
        <td></td>
        {#each users as k (k)}<th scope="col">{k + 1}</th>{/each}
      </tr>
    </thead>
    <tbody>
      {#each users as j (j)}
        <tr>
          <th scope="row">{j + 1}</th>
          {#each users as k (k)}
            {const rho = $derived(at(lab.link.r, j, k))}
            <td
              class={['cell', { strong: Math.abs(rho) > 0.6 }]}
              style:background={background(rho)}
              title="Users {j + 1} and {k + 1}: {format(rho)}"
            >
              <span class={{ 'visually-hidden': !showNumbers }}>{format(rho)}</span>
            </td>
          {/each}
        </tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  .scroll {
    position: relative;
    max-width: 26rem;
  }
  table {
    width: 100%;
    table-layout: fixed;
    border-collapse: separate;
    border-spacing: 2px;
    font-size: 0.875rem;
  }
  th {
    font-weight: 400;
    color: var(--ink-soft);
    padding: 0;
  }
  tr > :first-child {
    width: 1.6rem;
  }
  .cell {
    position: relative;
    height: 2.6rem;
    padding: 0;
    text-align: center;
    border-radius: 3px;
  }
  .dense .cell {
    height: 1.3rem;
  }
  .dense th {
    font-size: 0.6875rem;
  }
  .strong {
    color: #fff;
  }
</style>
