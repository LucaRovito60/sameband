<script lang="ts">
  import type { DetectorKind, LinearKind } from '../core/detectors';
  import { wilsonInterval, Z_95 } from '../core/stats';
  import { berSingleUser, sigmaFromEbN0Db } from '../core/theory';
  import { DETECTORS } from '../lib/detectors';
  import { formatBer } from '../lib/format';
  import type { Lab } from '../lib/lab.svelte';
  import { EBN0_RANGE } from '../lib/state';
  import MarkerIcon from './MarkerIcon.svelte';
  import MarkerShape from './MarkerShape.svelte';

  let { lab }: { lab: Lab } = $props();

  const HEIGHT = 400;
  const MARGIN = { top: 12, right: 14, bottom: 46, left: 50 };
  const DECADES = [0, 1, 2, 3, 4, 5];
  const FLOOR = 1e-5;
  /** Below this many errors a point is drawn as an upper limit, not as an estimate. */
  const FEW_ERRORS = 5;

  let width = $state(0);
  let hover = $state<number | null>(null);

  const plotRight = $derived(Math.max(width - MARGIN.right, MARGIN.left + 1));
  const plotBottom = HEIGHT - MARGIN.bottom;
  /** Room for half a marker at both ends. */
  const INSET = 12;
  const x = (db: number) =>
    MARGIN.left +
    INSET +
    ((db - EBN0_RANGE.min) / (EBN0_RANGE.max - EBN0_RANGE.min)) *
      (plotRight - MARGIN.left - 2 * INSET);
  const y = (p: number) =>
    MARGIN.top + (Math.log10(p) / Math.log10(FLOOR)) * (plotBottom - MARGIN.top);

  /** Polyline that leaves the plot at the floor instead of diving below it. */
  function path(values: { db: number; p: number }[]): string {
    return values
      .map(
        ({ db, p }, i) =>
          `${i === 0 ? 'M' : 'L'}${x(db).toFixed(1)} ${y(Math.max(p, 1e-12)).toFixed(1)}`,
      )
      .join('');
  }

  const boundValues = Array.from({ length: 57 }, (_, i) => {
    const db = EBN0_RANGE.min + i * 0.25;
    return { db, p: berSingleUser(1, sigmaFromEbN0Db(db)) };
  });

  const curves = $derived(
    lab.visible.flatMap((d) => {
      const values = lab.theory.flatMap(({ ebN0Db, ber }) => {
        const p = ber[d.kind as LinearKind];
        return p === undefined ? [] : [{ db: ebN0Db, p }];
      });
      return values.length > 1 ? [{ ...d, d: path(values) }] : [];
    }),
  );

  function estimate(db: number, kind: DetectorKind) {
    const e = lab.points.get(db)?.estimates.find((item) => item.detector === kind);
    if (!e || e.bits === 0) return null;
    const errors = e.errors[0];
    return { errors, bits: e.bits, p: errors / e.bits, ...wilsonInterval(errors, e.bits, Z_95) };
  }

  const marks = $derived(
    lab.visible.flatMap((d) =>
      [...lab.points.keys()].flatMap((db) => {
        const e = estimate(db, d.kind);
        if (!e) return [];
        const limit = e.errors < FEW_ERRORS;
        const top = limit ? e.high : e.p;
        return top < FLOOR ? [] : [{ ...e, ...d, limit, cx: x(db), key: `${d.kind}${db}` }];
      }),
    ),
  );

  function onPointerMove(event: PointerEvent) {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const at = event.clientX - box.left;
    const known = [...lab.points.keys()];
    if (known.length === 0) return;
    hover = known.reduce((a, b) => (Math.abs(x(b) - at) < Math.abs(x(a) - at) ? b : a));
  }
</script>

<ul class="legend">
  {#each DETECTORS as d (d.kind)}
    {const reason = $derived(lab.unavailable.get(d.kind))}
    <li>
      <label class={{ off: reason }} title={reason ?? d.summary}>
        <input
          type="checkbox"
          checked={!lab.hidden.has(d.kind) && !reason}
          disabled={!!reason}
          onchange={() => lab.toggle(d.kind)}
        />
        <MarkerIcon marker={d.marker} color={d.color} />
        {d.name}
      </label>
    </li>
  {/each}
</ul>

<div class="chart" bind:clientWidth={width}>
  <svg
    {width}
    height={HEIGHT}
    role="img"
    aria-label="Bit error rate of user 1 against Eb/N0, logarithmic scale. The table lists the values at the selected Eb/N0."
    onpointermove={onPointerMove}
    onpointerleave={() => (hover = null)}
  >
    <defs>
      <clipPath id="plot">
        <rect
          x={MARGIN.left}
          y={MARGIN.top}
          width={plotRight - MARGIN.left}
          height={plotBottom - MARGIN.top}
        />
      </clipPath>
    </defs>
    {#each DECADES as n (n)}
      <line class="grid" x1={MARGIN.left} x2={plotRight} y1={y(10 ** -n)} y2={y(10 ** -n)} />
      <text class="tick" x={MARGIN.left - 8} y={y(10 ** -n) + 4} text-anchor="end">
        {#if n === 0}1{:else}10<tspan dy="-5" font-size="10">−{n}</tspan>{/if}
      </text>
    {/each}
    {#each [0, 2, 4, 6, 8, 10, 12, 14] as db (db)}
      <text class="tick" x={x(db)} y={plotBottom + 20} text-anchor="middle">{db}</text>
    {/each}
    <text class="tick" x={(MARGIN.left + plotRight) / 2} y={HEIGHT - 6} text-anchor="middle">
      Eb/N0 of user 1 (dB)
    </text>

    <line
      class="now"
      x1={x(lab.state.ebN0Db)}
      x2={x(lab.state.ebN0Db)}
      y1={MARGIN.top}
      y2={plotBottom}
    />
    <g clip-path="url(#plot)">
      <path class="bound" d={path(boundValues)} />
      {#each curves as curve (curve.kind)}
        <path
          class="curve"
          d={curve.d}
          stroke="var({curve.color})"
          stroke-width={curve.kind === 'decorrelator' ? 5 : 2}
        />
      {/each}
    </g>
    {#each marks as m (m.key)}
      {#if m.limit}
        <g transform="translate({m.cx} {y(m.high)})" stroke="var({m.color})" class="limit">
          <path d="M-5 0H5M0 0V13M-4 9L0 13L4 9" />
        </g>
      {:else}
        <line
          class="error-bar"
          x1={m.cx}
          x2={m.cx}
          y1={y(m.high)}
          y2={y(Math.max(m.low, FLOOR))}
          stroke="var({m.color})"
        />
        <g transform="translate({m.cx} {y(m.p)})">
          <MarkerShape marker={m.marker} color={m.color} />
        </g>
      {/if}
    {/each}
    {#if hover !== null}
      <line class="hover" x1={x(hover)} x2={x(hover)} y1={MARGIN.top} y2={plotBottom} />
    {/if}
  </svg>

  {#if hover !== null}
    <div
      class="tooltip"
      style:left="{Math.min(Math.max(x(hover) + 10, 0), Math.max(width - 210, 0))}px"
    >
      <strong>Eb/N0 = {hover} dB</strong>
      {#each lab.visible as d (d.kind)}
        {const e = $derived(hover === null ? null : estimate(hover, d.kind))}
        {#if e}
          <div>
            <MarkerIcon marker={d.marker} color={d.color} />
            <span>{d.name}</span>
            <span class="value">
              {e.errors < FEW_ERRORS ? `< ${formatBer(e.high)}` : formatBer(e.p)}
            </span>
          </div>
        {/if}
      {/each}
    </div>
  {/if}
</div>

<p class="soft notes">
  Markers are simulated, with 95% intervals; solid lines are closed-form theory; the dashed line is
  user 1 alone on the channel. An arrow marks an upper limit: fewer than {FEW_ERRORS} errors were seen.
</p>

<style>
  .legend {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1.1rem;
    margin: 0 0 0.5rem;
    padding: 0;
    list-style: none;
  }
  label {
    display: flex;
    align-items: center;
    gap: 0.35rem;
    min-height: 2.5rem;
    cursor: pointer;
  }
  label.off {
    color: var(--ink-soft);
    text-decoration: line-through;
    cursor: default;
  }
  input {
    width: 1.1rem;
    height: 1.1rem;
    accent-color: var(--ink);
  }
  .chart {
    position: relative;
  }
  svg {
    display: block;
    touch-action: pan-y;
  }
  .grid {
    stroke: var(--line);
  }
  .tick {
    fill: var(--ink-soft);
    font-size: 13px;
  }
  .now {
    stroke: var(--user1);
    stroke-width: 10;
    opacity: 0.18;
  }
  .hover {
    stroke: var(--ink-soft);
  }
  .bound {
    fill: none;
    stroke: var(--ink-soft);
    stroke-width: 1.5;
    stroke-dasharray: 6 4;
  }
  .curve {
    fill: none;
    stroke-linejoin: round;
  }
  .error-bar {
    stroke-width: 2;
  }
  .limit {
    fill: none;
    stroke-width: 2;
  }
  .tooltip {
    position: absolute;
    top: 12px;
    width: 210px;
    padding: 0.6rem 0.75rem;
    background: var(--surface);
    border: 1px solid var(--control);
    border-radius: 6px;
    font-size: 0.875rem;
    pointer-events: none;
  }
  .tooltip div {
    display: flex;
    align-items: center;
    gap: 0.35rem;
  }
  .value {
    margin-left: auto;
  }
  .notes {
    margin-top: 0.5rem;
    font-size: 0.9375rem;
  }
</style>
