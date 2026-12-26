<script lang="ts">
  import type { Diagnosis } from '../core/checker/diagnose';
  import type { Curve } from '../core/checker/scenarios';

  interface Props {
    result: Diagnosis;
    /** Curves of the compatible causes, already named. */
    others: { name: string; curve: Curve }[];
  }
  let { result, others }: Props = $props();

  const HEIGHT = 380;
  const MARGIN = { top: 12, right: 16, bottom: 46, left: 50 };
  const STEPS = 60;
  const STYLES = [
    { color: '--mf', dash: '9 5' },
    { color: '--decorrelator', dash: '2 5' },
    { color: '--mmse', dash: '12 4 2 4' },
    { color: '--ml', dash: '5 3' },
  ];

  let width = $state(0);

  const range = $derived.by(() => {
    const all = result.points.map((p) => p.ebN0Db);
    const low = Math.min(...all);
    const high = Math.max(...all);
    const room = Math.max((high - low) * 0.06, 0.5);
    return { low: low - room, high: high + room };
  });
  /** Whole decades that hold every measured and expected rate, down to 1e-12. */
  const decades = $derived.by(() => {
    const rates = result.points.flatMap((p) => [
      p.expected,
      p.errors > 0 ? p.rate : p.interval.high,
    ]);
    const lowest = Math.max(1e-12, Math.min(...rates));
    return Math.max(1, Math.ceil(-Math.log10(lowest) + 0.15));
  });
  const right = $derived(Math.max(width - MARGIN.right, MARGIN.left + 1));
  const bottom = HEIGHT - MARGIN.bottom;
  const x = (db: number) =>
    MARGIN.left + ((db - range.low) / (range.high - range.low)) * (right - MARGIN.left);
  const y = (p: number) =>
    MARGIN.top +
    (Math.min(-Math.log10(Math.max(p, 1e-300)), decades + 2) / decades) * (bottom - MARGIN.top);

  const path = (curve: Curve) =>
    Array.from({ length: STEPS + 1 }, (_, i) => {
      const db = range.low + (i / STEPS) * (range.high - range.low);
      return `${i === 0 ? 'M' : 'L'}${x(db).toFixed(1)} ${y(curve(db)).toFixed(1)}`;
    }).join('');

  const ticks = $derived.by(() => {
    const span = range.high - range.low;
    const step = [0.5, 1, 2, 5, 10, 20].find((s) => span / s <= (width < 480 ? 6 : 10)) ?? 20;
    const first = Math.ceil(range.low / step);
    return Array.from(
      { length: Math.floor(range.high / step) - first + 1 },
      (_, i) => (first + i) * step,
    );
  });
  const every = $derived(Math.ceil(decades / 7));
</script>

<div bind:clientWidth={width}>
  <svg
    {width}
    height={HEIGHT}
    role="img"
    aria-label="Error rate against Eb/N0, logarithmic scale: your points with 95% intervals, and the exact theory. The table lists every value."
  >
    <defs>
      <clipPath id="check-plot">
        <rect
          x={MARGIN.left}
          y={MARGIN.top}
          width={right - MARGIN.left}
          height={bottom - MARGIN.top}
        />
      </clipPath>
    </defs>
    {#each Array.from({ length: decades + 1 }, (_, n) => n) as n (n)}
      <line class="grid" x1={MARGIN.left} x2={right} y1={y(10 ** -n)} y2={y(10 ** -n)} />
      {#if n % every === 0}
        <text class="tick" x={MARGIN.left - 8} y={y(10 ** -n) + 4} text-anchor="end">
          {#if n === 0}1{:else}10<tspan dy="-5" font-size="10">−{n}</tspan>{/if}
        </text>
      {/if}
    {/each}
    {#each ticks as db (db)}
      <text class="tick" x={x(db)} y={bottom + 20} text-anchor="middle">
        {String(db).replace('-', '−')}
      </text>
    {/each}
    <text class="tick" x={(MARGIN.left + right) / 2} y={HEIGHT - 6} text-anchor="middle">
      Eb/N0 written in your data (dB)
    </text>
    <g clip-path="url(#check-plot)">
      <path class="theory" d={path(result.theory)} />
      {#each others as other, i (other.name)}
        <path
          class="other"
          d={path(other.curve)}
          stroke="var({STYLES[i % STYLES.length].color})"
          stroke-dasharray={STYLES[i % STYLES.length].dash}
        />
      {/each}
      {#each result.points as p, i (i)}
        <g class={p.verdict} transform="translate({x(p.ebN0Db)} 0)">
          <line y1={y(p.interval.high)} y2={y(Math.max(p.interval.low, 1e-300))} />
          {#if p.errors > 0}
            {#if p.verdict === 'incompatible'}
              <path transform="translate(0 {y(p.rate)})" d="M-5 -5L5 5M5 -5L-5 5" />
            {:else}
              <circle cy={y(p.rate)} r="5" />
            {/if}
          {:else}
            <path transform="translate(0 {y(p.interval.high)})" d="M-6 0H6" />
          {/if}
        </g>
      {/each}
    </g>
  </svg>
</div>

<ul>
  <li><svg width="26" height="10"><path class="theory" d="M0 5H26" /></svg> Exact theory</li>
  {#each others as other, i (other.name)}
    <li>
      <svg width="26" height="10">
        <path
          class="other"
          d="M0 5H26"
          stroke="var({STYLES[i % STYLES.length].color})"
          stroke-dasharray={STYLES[i % STYLES.length].dash}
        />
      </svg>
      {other.name}
    </li>
  {/each}
  <li>
    <svg width="14" height="14" class="compatible"><circle cx="7" cy="7" r="5" /></svg> Compatible
  </li>
  <li>
    <svg width="14" height="14" class="few-errors"><circle cx="7" cy="7" r="5" /></svg> Fewer than 10
    errors
  </li>
  {#if result.points.some((p) => p.errors === 0)}
    <li>
      <svg width="14" height="14" class="few-errors"><path d="M1 2H13M7 2V13" /></svg> No errors seen:
      upper limit
    </li>
  {/if}
  <li>
    <svg width="14" height="14" class="incompatible"><path d="M2 2L12 12M12 2L2 12" /></svg> Not compatible
  </li>
</ul>

<style>
  svg {
    display: block;
    flex: none;
  }
  .grid {
    stroke: var(--line);
  }
  .tick {
    fill: var(--ink-soft);
    font-size: 13px;
  }
  .theory {
    fill: none;
    stroke: var(--ink);
    stroke-width: 2;
  }
  .other {
    fill: none;
    stroke-width: 2.5;
  }
  .compatible,
  .few-errors {
    stroke: var(--user1);
    fill: var(--user1);
    stroke-width: 2;
  }
  .few-errors {
    fill: var(--surface);
  }
  .incompatible {
    stroke: var(--danger);
    stroke-width: 2.5;
    fill: none;
  }
  ul {
    display: flex;
    flex-wrap: wrap;
    gap: 0.3rem 1.1rem;
    margin: 0.6rem 0 0;
    padding: 0;
    list-style: none;
  }
  li {
    display: flex;
    align-items: center;
    gap: 0.4rem;
  }
</style>
