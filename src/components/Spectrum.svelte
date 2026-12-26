<script lang="ts">
  import { at } from '../core/matrix';
  import { pulseSpectrum } from '../core/spectrum';
  import type { Lab } from '../lib/lab.svelte';
  import { readColors } from '../lib/theme.svelte';
  import Canvas from './Canvas.svelte';

  let { lab }: { lab: Lab } = $props();

  const nChips = $derived(lab.link.s.rows);
  const chips = $derived(Array.from({ length: nChips }, (_, i) => at(lab.link.s, i, 0)));

  function draw(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const c = readColors(['--ink', '--ink-soft', '--line', '--user1', '--surface']);
    const base = height - 26;
    const reach = nChips * 1.5;
    const x = (f: number) => width / 2 + (f / reach) * (width / 2);
    const y = (p: number) => base - p * (base - 8);

    const curve = (pulse: number[]) => {
      ctx.beginPath();
      for (let px = 0; px <= width; px += 0.5) {
        ctx.lineTo(px, y(pulseSpectrum(pulse, (px / width - 0.5) * 2 * reach)));
      }
    };

    ctx.strokeStyle = c['--line'];
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, base);
    ctx.lineTo(width, base);
    ctx.stroke();

    curve([1]);
    ctx.strokeStyle = c['--ink-soft'];
    ctx.lineWidth = 1.5;
    ctx.stroke();

    curve(chips);
    ctx.globalAlpha = 0.15;
    ctx.fillStyle = c['--user1'];
    ctx.fill();
    ctx.globalAlpha = 1;
    ctx.strokeStyle = c['--user1'];
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = c['--ink-soft'];
    ctx.textBaseline = 'alphabetic';
    ctx.textAlign = 'center';
    for (const f of [-nChips, 0, nChips]) {
      ctx.fillText(f === 0 ? '0' : `${f < 0 ? '−' : '+'}${nChips}/T`, x(f), height - 6);
    }
    ctx.textAlign = 'left';
    ctx.fillText('One long pulse', x(0) + 14, 24);
    // Label the spread spectrum at its highest point outside the narrow pulse.
    let best = 2;
    for (let f = 2; f < nChips; f += 0.05) {
      if (pulseSpectrum(chips, f) > pulseSpectrum(chips, best)) best = f;
    }
    ctx.textAlign = 'center';
    ctx.fillText(`${nChips} chips`, x(best), y(pulseSpectrum(chips, best)) - 8);
  }
</script>

<Canvas
  height={220}
  {draw}
  label="Energy spectrum of one bit. As one long pulse it is a tall peak about 1/T wide; as {nChips} chips it is low and about {nChips} times wider. Both have the same area."
/>
<p class="soft">
  Energy of one bit across frequency; <span class="math">T</span> is the duration of the bit. Both shapes
  have the same area, so the same energy.
</p>
