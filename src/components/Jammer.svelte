<script lang="ts">
  import { jammerSwing, processingGainDb, toneResponse } from '../core/jammer';
  import { identity } from '../core/matrix';
  import { pulseSpectrum } from '../core/spectrum';
  import { berLinear } from '../core/theory';
  import { formatBer } from '../lib/format';
  import type { Lab } from '../lib/lab.svelte';
  import { readColors } from '../lib/theme.svelte';
  import Canvas from './Canvas.svelte';

  let { lab }: { lab: Lab } = $props();

  const HEIGHT = 170;
  const code = $derived(Array.from(lab.link.s.data));
  const nChips = $derived(code.length);
  const jammer = $derived(lab.link.jammer ?? { power: 0, frequency: 0 });

  const inputDb = $derived(lab.state.jammerDb ?? 0);
  const gainDb = $derived(processingGainDb(code, jammer.frequency));
  const blocked = $derived(toneResponse(code, jammer.frequency) < 1e-9);
  const averageDb = $derived(10 * Math.log10(nChips));

  /** The same tone against a bit sent as one long pulse, at its worst frequency: the carrier. */
  const unspreadBer = $derived(
    berLinear(
      identity(1),
      identity(1),
      [1],
      lab.sigma,
      0,
      jammerSwing({ power: jammer.power * nChips, frequency: 0 }, [1]),
    ),
  );

  const signed = (db: number) => `${db < 0 ? '−' : '+'}${Math.abs(db).toFixed(1)} dB`;

  /** The tone in one bit interval, for two phases a quarter turn apart: their mean is the average over all phases. */
  const tones = $derived(
    [0, Math.PI / 2].map((theta) =>
      code.map(
        (_, i) =>
          Math.sqrt(2 * jammer.power) *
          Math.cos((2 * Math.PI * jammer.frequency * i) / nChips + theta),
      ),
    ),
  );
  const despread = (pulse: number[]) => pulse.map((x, i) => x * code[i] * Math.sqrt(nChips));

  /** Amplitude spectra on a grid of frequencies, before and after multiplying by the code. */
  const spectra = $derived.by(() => {
    const reach = nChips * 0.75;
    const steps = 900;
    const amplitude = (pulses: number[][]) =>
      Array.from({ length: steps + 1 }, (_, i) => {
        const f = (i / steps - 0.5) * 2 * reach;
        const mean = pulses.reduce((sum, p) => sum + pulseSpectrum(p, f), 0) / pulses.length;
        return Math.sqrt(mean);
      });
    const panels = [
      { title: 'Before: on the band', user: amplitude([code]), jammer: amplitude(tones) },
      {
        title: 'After: multiplied by the code',
        user: amplitude([despread(code)]),
        jammer: amplitude(tones.map(despread)),
      },
    ];
    const peak = Math.max(...panels.flatMap((p) => [...p.user, ...p.jammer]));
    return { reach, steps, panels, peak };
  });

  function draw(panel: (typeof spectra.panels)[number]) {
    return (ctx: CanvasRenderingContext2D, width: number, height: number) => {
      const c = readColors(['--ink-soft', '--line', '--user1', '--danger']);
      const base = height - 24;
      const x = (i: number) => (i / spectra.steps) * width;
      const y = (a: number) => base - (a / spectra.peak) * (base - 10);

      ctx.strokeStyle = c['--line'];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, base);
      ctx.lineTo(width, base);
      ctx.stroke();

      const curves = [
        { values: panel.jammer, color: c['--danger'], dash: [5, 3] },
        { values: panel.user, color: c['--user1'], dash: [] },
      ];
      for (const { values, color, dash } of curves) {
        ctx.beginPath();
        values.forEach((a, i) => ctx.lineTo(x(i), y(a)));
        ctx.globalAlpha = 0.14;
        ctx.fillStyle = color;
        ctx.fill();
        ctx.globalAlpha = 1;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.75;
        ctx.setLineDash(dash);
        ctx.stroke();
        ctx.setLineDash([]);
      }

      ctx.fillStyle = c['--ink-soft'];
      ctx.textBaseline = 'alphabetic';
      ctx.textAlign = 'center';
      const half = Math.floor(nChips / 2);
      for (const f of [-half, 0, half]) {
        const text = f === 0 ? '0' : `${f < 0 ? '−' : '+'}${half}/T`;
        ctx.fillText(text, (f / spectra.reach / 2 + 0.5) * width, height - 5);
      }
    };
  }
</script>

<div class="panels">
  {#each spectra.panels as panel (panel.title)}
    <figure>
      <figcaption>{panel.title}</figcaption>
      <Canvas
        height={HEIGHT}
        draw={draw(panel)}
        label="{panel.title}. {panel.title.startsWith('Before')
          ? 'The jammer is a pair of tall narrow peaks, user 1 is low and wide.'
          : 'User 1 is one tall narrow peak, the jammer is low and wide.'}"
      />
    </figure>
  {/each}
</div>
<p class="key">
  <span><i class="user"></i> user 1</span>
  <span><i class="jammer"></i> jammer</span>
</p>
<dl>
  <div>
    <dt>Jammer against user 1, before</dt>
    <dd>{signed(inputDb)}</dd>
  </div>
  <div>
    <dt>After</dt>
    <dd>{blocked ? 'removed' : signed(inputDb - gainDb)}</dd>
  </div>
  <div>
    <dt>Processing gain here</dt>
    <dd>{blocked ? 'no limit' : `${gainDb.toFixed(1)} dB`}</dd>
  </div>
  <div>
    <dt>Average over the band, 10 log<sub>10</sub> {nChips}</dt>
    <dd>{averageDb.toFixed(1)} dB</dd>
  </div>
  <div>
    <dt>Errors without spreading, tone on the carrier</dt>
    <dd>{formatBer(unspreadBer)}</dd>
  </div>
</dl>
<p class="soft">
  Amplitude across frequency for one bit of duration <span class="math">T</span>, both panels on the
  same scale. The jammer is averaged over its phase, which is random in every bit.
</p>

<style>
  .panels {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 17rem), 1fr));
    gap: 1rem;
  }
  figure {
    margin: 0;
    min-width: 0;
  }
  figcaption {
    font-weight: 650;
    margin-bottom: 0.4rem;
  }
  .key {
    display: flex;
    gap: 1.25rem;
  }
  .key i {
    display: inline-block;
    width: 1.4rem;
    margin-right: 0.3rem;
    vertical-align: middle;
    border-top: 3px solid var(--user1);
  }
  .key .jammer {
    border-top: 3px dashed var(--danger);
  }
  dl {
    margin: 0;
  }
  dl div {
    display: flex;
    justify-content: space-between;
    gap: 1rem;
    padding: 0.4rem 0;
    border-bottom: 1px solid var(--line);
  }
  dd {
    margin: 0;
    font-weight: 650;
    white-space: nowrap;
  }
</style>
