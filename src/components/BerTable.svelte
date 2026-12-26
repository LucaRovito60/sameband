<script lang="ts">
  import type { LinearKind } from '../core/detectors';
  import { wilsonInterval, Z_95 } from '../core/stats';
  import { berSingleUser } from '../core/theory';
  import { formatBer, formatCount, formatOneIn } from '../lib/format';
  import type { Lab } from '../lib/lab.svelte';
  import MarkerIcon from './MarkerIcon.svelte';

  let { lab }: { lab: Lab } = $props();

  const rows = $derived(
    lab.visible.map((d) => {
      const e = lab.current?.estimates.find((item) => item.detector === d.kind);
      const errors = e?.errors[0] ?? 0;
      const interval = e && e.bits > 0 ? wilsonInterval(errors, e.bits, Z_95) : null;
      return { ...d, e, errors, interval, theory: lab.currentTheory?.ber[d.kind as LinearKind] };
    }),
  );
  const bound = $derived(berSingleUser(1, lab.sigma));
</script>

<div class="scroll">
  <table>
    <caption>User 1 at Eb/N0 = {lab.state.ebN0Db} dB</caption>
    <thead>
      <tr>
        <th scope="col">Detector</th>
        <th scope="col">In words</th>
        <th scope="col">Simulated BER</th>
        <th scope="col">Theory</th>
        <th scope="col" class="wide">95% interval</th>
        <th scope="col" class="wide">Bits</th>
      </tr>
    </thead>
    <tbody>
      {#each rows as row (row.kind)}
        <tr>
          <th scope="row">
            <span class="name"><MarkerIcon marker={row.marker} color={row.color} />{row.name}</span>
          </th>
          {#if row.e && row.interval}
            <td>{row.errors ? formatOneIn(row.errors / row.e.bits) : 'no error seen'}</td>
            <td>
              {row.errors
                ? formatBer(row.errors / row.e.bits)
                : `< ${formatBer(row.interval.high)}`}
            </td>
          {:else}
            <td class="soft">waiting</td>
            <td></td>
          {/if}
          <td>{row.theory === undefined ? 'no formula' : formatBer(row.theory)}</td>
          <td class="wide">
            {#if row.interval}{formatBer(row.interval.low)} to {formatBer(row.interval.high)}{/if}
          </td>
          <td class="wide">{row.e ? formatCount(row.e.bits) : ''}</td>
        </tr>
      {/each}
      <tr class="bound">
        <th scope="row">Alone on the channel</th>
        <td>{formatOneIn(bound)}</td>
        <td></td>
        <td>{formatBer(bound)}</td>
        <td class="wide"></td>
        <td class="wide"></td>
      </tr>
    </tbody>
  </table>
</div>

<style>
  .scroll {
    overflow-x: auto;
  }
  table {
    width: 100%;
    border-collapse: collapse;
    font-size: 0.9375rem;
  }
  caption {
    text-align: left;
    font-weight: 650;
    padding-bottom: 0.4rem;
  }
  th,
  td {
    padding: 0.45rem 0.75rem 0.45rem 0;
    text-align: left;
    font-weight: 400;
    border-bottom: 1px solid var(--line);
  }
  thead th {
    color: var(--ink-soft);
    vertical-align: bottom;
  }
  .name {
    display: inline-flex;
    align-items: center;
    gap: 0.35rem;
  }
  .bound > * {
    border-bottom: 0;
    color: var(--ink-soft);
  }
  @media (max-width: 40rem) {
    .wide {
      display: none;
    }
    table {
      font-size: 0.875rem;
    }
    th,
    td {
      padding-right: 0.5rem;
    }
  }
</style>
