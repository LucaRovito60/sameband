<script lang="ts">
  import { constellations, strongestOther, type Constellation } from '../lib/display';
  import { detectorInfo } from '../lib/detectors';
  import type { Lab } from '../lib/lab.svelte';
  import { readColors } from '../lib/theme.svelte';
  import Canvas from './Canvas.svelte';

  let { lab, only }: { lab: Lab; only?: readonly string[] } = $props();

  const POINTS = 400;
  const HEIGHT = 190;

  const other = $derived(strongestOther(lab.link.amplitudes));
  const panels = $derived(
    constellations(lab.link, lab.sigma, lab.state.seed, POINTS).filter(
      (c) => !only || only.includes(c.kind),
    ),
  );
  /** One scale for all panels, wide enough for the most scattered one. */
  const reach = $derived.by(() => {
    const extremes = (values: Float64Array) =>
      Float64Array.from(values, Math.abs).sort()[Math.floor(POINTS * 0.99)];
    return {
      x: Math.max(2, ...panels.map((p) => extremes(p.x))) * 1.08,
      y: Math.max(1.6, ...panels.map((p) => extremes(p.y))) * 1.08,
    };
  });

  function drawPanel(panel: Constellation) {
    return (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const c = readColors(['--ink', '--ink-soft', '--line', '--user1', '--others', '--surface']);
      const px = (x: number) => width / 2 + (x / reach.x) * (width / 2);
      const py = (y: number) => height / 2 - (y / reach.y) * (height / 2);

      ctx.strokeStyle = c['--line'];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, height / 2);
      ctx.lineTo(width, height / 2);
      ctx.stroke();
      // The decision boundary of user 1.
      ctx.strokeStyle = c['--ink'];
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(width / 2, 0);
      ctx.lineTo(width / 2, height);
      ctx.stroke();

      for (const bit of [-1, 1]) {
        ctx.fillStyle = ctx.strokeStyle = bit === 1 ? c['--user1'] : c['--others'];
        ctx.lineWidth = 1.25;
        panel.x.forEach((x, n) => {
          if (panel.bits[n] !== bit) return;
          // With a single user there is no second axis: spread the points to keep them visible.
          const y = other === null ? ((n % 21) - 10) / 10 : panel.y[n];
          ctx.beginPath();
          ctx.arc(px(x), py(y), 2.4, 0, 2 * Math.PI);
          if (bit === 1) ctx.fill();
          else ctx.stroke();
        });
      }
    };
  }
</script>

<div class="panels">
  {#each panels as panel (panel.kind)}
    <figure>
      <figcaption>
        <strong>{detectorInfo(panel.kind).name}</strong>
        <span class="soft">{panel.errors} wrong of {POINTS}</span>
      </figcaption>
      <Canvas
        height={HEIGHT}
        draw={drawPanel(panel)}
        label="{detectorInfo(panel.kind)
          .name}: {POINTS} outputs for user 1 plotted against user {(other ?? 0) +
          1}. {panel.errors} fall on the wrong side of the boundary."
      />
    </figure>
  {/each}
</div>
<p class="key">
  <span><i class="dot sent-plus"></i> user 1 sent +1</span>
  <span><i class="dot sent-minus"></i> user 1 sent −1</span>
</p>
<p class="soft">
  Across: output for user 1.
  {#if other !== null}Up: output for user {other + 1}, the strongest of the others.{/if}
  The vertical line is the decision: a filled dot on its left is an error.
</p>

<style>
  .panels {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 1rem;
  }
  figure {
    margin: 0;
    min-width: 0;
  }
  figcaption {
    display: grid;
    margin-bottom: 0.4rem;
    font-size: 0.9375rem;
  }
  .key {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.25rem;
    margin: 0.9rem 0 0.25rem;
  }
  .dot {
    display: inline-block;
    width: 0.65rem;
    height: 0.65rem;
    border-radius: 50%;
    border: 2px solid var(--others);
  }
  .sent-plus {
    border-color: var(--user1);
    background: var(--user1);
  }
</style>
