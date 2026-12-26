<script lang="ts">
  import { worstLeak } from '../core/delays';
  import { buildLink } from '../core/link';
  import { at } from '../core/matrix';
  import type { Lab } from '../lib/lab.svelte';
  import { readColors } from '../lib/theme.svelte';
  import Canvas from './Canvas.svelte';

  let { lab }: { lab: Lab } = $props();

  const LABEL_WIDTH = 74;
  const delay = $derived(lab.state.delayChips ?? 0);
  /** The codes themselves, before the delay is applied. */
  const codes = $derived(buildLink({ ...lab.linkConfig, delayChips: 0 }).s);
  const nChips = $derived(codes.rows);
  const leaks = $derived(Array.from({ length: nChips }, (_, d) => worstLeak(codes, 0, 1, d)));
  const worst = $derived(Math.max(...leaks));

  const percent = (x: number) => `${Math.round(x * 100)}%`;

  /** Signs of the chips in the interval of user 1, for the bits of user 2 that leak the most. */
  const alignment = $derived.by(() => {
    const user1 = Array.from({ length: nChips }, (_, i) => Math.sign(at(codes, i, 0)));
    const chip2 = (i: number) =>
      Math.sign(at(codes, i < delay ? nChips - delay + i : i - delay, 1));
    const part = (from: number, to: number) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += user1[i] * chip2(i);
      return sum < 0 ? -1 : 1;
    };
    const before = part(0, delay);
    const after = part(delay, nChips);
    const user2 = user1.map((_, i) => chip2(i) * (i < delay ? before : after));
    return { user1, user2, product: user1.map((c, i) => c * user2[i]) };
  });

  function drawAlignment(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const c = readColors(['--ink', '--ink-soft', '--line', '--user1', '--others']);
    const chipWidth = (width - LABEL_WIDTH) / nChips;
    const lanes = [
      { name: 'User 1', values: alignment.user1, color: c['--user1'], fill: false },
      { name: 'User 2', values: alignment.user2, color: c['--others'], fill: false },
      { name: 'Product', values: alignment.product, color: c['--ink'], fill: true },
    ];
    const lane = (height - 18) / lanes.length;
    ctx.textBaseline = 'middle';
    lanes.forEach(({ name, values, color, fill }, row) => {
      const middle = 18 + lane * (row + 0.5);
      const half = lane * 0.32;
      ctx.fillStyle = c['--ink'];
      ctx.textAlign = 'left';
      ctx.fillText(name, 0, middle);
      ctx.strokeStyle = c['--line'];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(LABEL_WIDTH, middle);
      ctx.lineTo(width, middle);
      ctx.stroke();
      if (fill) {
        ctx.fillStyle = color;
        ctx.globalAlpha = 0.25;
        values.forEach((v, i) => {
          ctx.fillRect(
            LABEL_WIDTH + i * chipWidth,
            v > 0 ? middle - half : middle,
            chipWidth,
            half,
          );
        });
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = color;
      ctx.lineWidth = 2;
      ctx.beginPath();
      values.forEach((v, i) => {
        ctx.lineTo(LABEL_WIDTH + i * chipWidth, middle - v * half);
        ctx.lineTo(LABEL_WIDTH + (i + 1) * chipWidth, middle - v * half);
      });
      ctx.stroke();
    });
    if (delay > 0) {
      const x = LABEL_WIDTH + delay * chipWidth;
      ctx.strokeStyle = c['--ink-soft'];
      ctx.lineWidth = 1;
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(x, 16);
      ctx.lineTo(x, 18 + 2 * lane);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = c['--ink-soft'];
      const right = x > width * 0.55;
      ctx.textAlign = right ? 'right' : 'left';
      ctx.fillText('next bit of user 2', right ? x - 4 : x + 4, 8);
    }
  }

  function drawLeaks(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const c = readColors(['--ink', '--ink-soft', '--line', '--user1', '--others']);
    const left = 44;
    const base = height - 22;
    const top = 10;
    const slot = (width - left) / nChips;
    const y = (v: number) => base - v * (base - top);
    ctx.textBaseline = 'middle';
    ctx.textAlign = 'right';
    for (const v of [0, 0.5, 1]) {
      ctx.strokeStyle = c['--line'];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(left, y(v));
      ctx.lineTo(width, y(v));
      ctx.stroke();
      ctx.fillStyle = c['--ink-soft'];
      ctx.fillText(percent(v), left - 6, y(v));
    }
    leaks.forEach((v, d) => {
      const barWidth = Math.max(2, slot - 2);
      const tall = Math.max(v * (base - top), 2);
      ctx.fillStyle = d === delay ? c['--user1'] : c['--others'];
      ctx.fillRect(left + d * slot + (slot - barWidth) / 2, base - tall, barWidth, tall);
    });
    ctx.fillStyle = c['--ink-soft'];
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    const every = nChips > 20 ? 5 : 2;
    for (let d = 0; d < nChips; d += every) {
      if (left + (d + 0.5) * slot > width - 10) continue;
      ctx.fillText(String(d), left + (d + 0.5) * slot, height - 5);
    }
  }
</script>

<Canvas
  height={170}
  draw={drawAlignment}
  label="Chips of user 1, of user 2 delayed by {delay} chips, and their product. The product averages {percent(
    leaks[delay],
  )}."
/>
<p>
  <strong>{percent(leaks[delay])} of user 2 leaks into user 1.</strong> That is the average of the product,
  for the bits of user 2 that do the most harm.
</p>
<h3>Leak at every delay, in chips</h3>
<Canvas
  height={170}
  draw={drawLeaks}
  label="Largest leak of user 2 into user 1 for each delay from 0 to {nChips -
    1} chips. Now {percent(leaks[delay])}; the worst delay gives {percent(worst)}."
/>
<p class="soft">
  This pair of codes leaks at most {percent(worst)}. The purple bar is the delay set now. Other
  pairs behave differently: some Walsh pairs barely collide, others completely.
</p>

<style>
  h3 {
    font-size: 1rem;
    margin: 0;
  }
</style>
