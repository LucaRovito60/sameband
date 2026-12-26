<script lang="ts">
  import { traceSignals } from '../lib/display';
  import type { Lab } from '../lib/lab.svelte';
  import { readColors } from '../lib/theme.svelte';
  import Canvas from './Canvas.svelte';

  let { lab }: { lab: Lab } = $props();

  const INTERVALS = 2;
  const LABEL_WIDTH = 74;
  const GAP = 10;
  const HEADER = 22;

  const trace = $derived(traceSignals(lab.link, lab.sigma, lab.state.seed, INTERVALS));

  const maxAbs = (values: Float64Array) => values.reduce((m, x) => Math.max(m, Math.abs(x)), 0);

  /** Every trace shares one vertical scale, so a strong user really looks strong. */
  const layout = $derived.by(() => {
    const peaks = trace.users.map(maxAbs);
    const total = Math.max(maxAbs(trace.sum), maxAbs(trace.received));
    const scale = Math.min(60 / total, 18 / Math.max(...peaks));
    const lanes: { values: Float64Array; half: number; name: string; role: 'user' | 'band' }[] = [
      ...trace.users.map((values, k) => ({
        values,
        half: Math.max(8, peaks[k] * scale),
        name: `User ${k + 1}`,
        role: 'user' as const,
      })),
      // Alone, the sum would only repeat user 1.
      ...(trace.users.length > 1
        ? [
            {
              values: trace.sum,
              half: Math.max(14, maxAbs(trace.sum) * scale),
              name: 'Sum',
              role: 'band' as const,
            },
          ]
        : []),
      {
        values: trace.received,
        half: Math.max(14, maxAbs(trace.received) * scale),
        name: '+ noise',
        role: 'band',
      },
    ];
    const height = HEADER + lanes.reduce((sum, lane) => sum + 2 * lane.half + GAP, 0);
    return { lanes, scale, height };
  });

  function draw(ctx: CanvasRenderingContext2D, width: number) {
    const c = readColors(['--ink', '--ink-soft', '--line', '--user1', '--others']);
    const { lanes, scale, height } = layout;
    const chipWidth = (width - LABEL_WIDTH) / (trace.nChips * INTERVALS);
    ctx.textBaseline = 'middle';

    ctx.strokeStyle = c['--line'];
    ctx.lineWidth = 1;
    for (let m = 0; m < INTERVALS; m++) {
      const x = LABEL_WIDTH + m * trace.nChips * chipWidth;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
      ctx.stroke();
      ctx.fillStyle = c['--ink-soft'];
      ctx.fillText(`Bit ${m + 1}`, x + 6, 10);
    }

    let y = HEADER;
    lanes.forEach(({ values, half, name, role }, index) => {
      y += half;
      const isUser1 = role === 'user' && index === 0;
      ctx.fillStyle = c['--ink'];
      ctx.fillText(name, 0, y);
      ctx.strokeStyle = c['--line'];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LABEL_WIDTH, y);
      ctx.lineTo(width, y);
      ctx.stroke();

      ctx.strokeStyle = isUser1 ? c['--user1'] : role === 'band' ? c['--ink'] : c['--others'];
      ctx.lineWidth = isUser1 ? 2 : 1.5;
      ctx.beginPath();
      values.forEach((value, t) => {
        const level = y - value * scale;
        ctx.lineTo(LABEL_WIDTH + t * chipWidth, level);
        ctx.lineTo(LABEL_WIDTH + (t + 1) * chipWidth, level);
      });
      ctx.stroke();
      y += half + GAP;
    });
  }

  const label = $derived(
    `Chips of ${trace.users.length} users over ${INTERVALS} bit intervals of ${trace.nChips} chips each, ` +
      `their sum and the sum with noise, all on one vertical scale. ` +
      `User 1 peaks at ${maxAbs(trace.users[0]).toFixed(2)}, the sum at ${maxAbs(trace.sum).toFixed(2)}.`,
  );
</script>

<Canvas height={layout.height} {label} {draw} />
