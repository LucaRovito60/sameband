<script lang="ts">
  import { RESOLUTION_DB, type Offset } from '../core/checker/diagnose';

  let { offset, wrong }: { offset: Offset; wrong: boolean } = $props();

  const HEIGHT = 84;
  const LINE = 46;
  let width = $state(0);

  const reach = $derived(Math.max(4, Math.ceil(Math.max(-offset.low, offset.high) + 1)));
  const x = (db: number) => 14 + ((db + reach) / (2 * reach)) * Math.max(width - 28, 1);
  const step = $derived([1, 2, 5, 10].find((s) => reach / s <= (width < 480 ? 4 : 8)) ?? 10);
  const ticks = $derived.by(() => {
    const n = Math.floor(reach / step);
    return Array.from({ length: 2 * n + 1 }, (_, i) => (i - n) * step);
  });
  const sign = (db: number) => (db > 0 ? `+${db}` : String(db).replace('-', '−'));
</script>

<div bind:clientWidth={width}>
  <svg {width} height={HEIGHT} aria-hidden="true">
    <rect
      class="tolerance"
      x={x(-RESOLUTION_DB)}
      y={LINE - 22}
      width={x(RESOLUTION_DB) - x(-RESOLUTION_DB)}
      height="44"
    />
    <line class="axis" x1={x(-reach)} x2={x(reach)} y1={LINE} y2={LINE} />
    {#each ticks as db (db)}
      <line class="axis" x1={x(db)} x2={x(db)} y1={LINE - 4} y2={LINE + 4} />
      <text x={x(db)} y={HEIGHT - 2} text-anchor="middle">{db === 0 ? '0 dB' : sign(db)}</text>
    {/each}
    <line class="theory" x1={x(0)} x2={x(0)} y1={LINE - 26} y2={LINE + 22} />
    <text x={x(0)} y="13" text-anchor="middle">theory</text>
    <g class={{ wrong }}>
      <rect
        class="interval"
        x={x(offset.low)}
        y={LINE - 6}
        width={Math.max(x(offset.high) - x(offset.low), 2)}
        height="12"
      />
      <rect class="estimate" x={x(offset.db) - 4} y={LINE - 14} width="8" height="28" />
    </g>
  </svg>
</div>

<style>
  svg {
    display: block;
  }
  text {
    fill: var(--ink-soft);
    font-size: 13px;
  }
  .tolerance {
    fill: var(--neutral);
  }
  .axis {
    stroke: var(--control);
  }
  .theory {
    stroke: var(--ink);
    stroke-width: 2;
  }
  g {
    fill: var(--user1);
  }
  g.wrong {
    fill: var(--danger);
  }
  .interval {
    opacity: 0.45;
  }
</style>
