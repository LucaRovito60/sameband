<script lang="ts">
  import { MARGIN_DB } from '../../core/gps/acquisition';
  import { COLUMNS, UNUSED, type Receiver } from '../../lib/receiver.svelte';
  import { rememberGps } from '../../lib/url';
  import { readColors } from '../../lib/theme.svelte';
  import type { Drawn } from '../../workers/gps';
  import Canvas from '../Canvas.svelte';
  import CopyLink from './CopyLink.svelte';

  interface Props {
    receiver: Receiver;
    /** Why the recording is not there, if it is not. */
    missing: string;
    retry: () => void;
  }
  let { receiver, missing, retry }: Props = $props();

  const PRN = 12;
  const MAX_NOISE_DB = 15;
  const MAX_MS = 32;

  /** A link may carry both sliders: #gps=bury&noise=12&ms=1 */
  function fromLink(name: string, max: number, min: number, otherwise: number): number {
    const text = new URLSearchParams(location.hash.slice(1)).get(name);
    const value = Math.round(Number(text));
    return text === null || !Number.isFinite(value)
      ? otherwise
      : Math.min(Math.max(value, min), max);
  }
  let noiseDb = $state(fromLink('noise', MAX_NOISE_DB, 0, 0));
  let ms = $state(fromLink('ms', MAX_MS, 1, 10));
  /** Opened from a link that starts with the satellite under noise. */
  const arrived = fromLink('noise', MAX_NOISE_DB, 0, 0) > 0;
  let seed = $state(fromLink('draw', 9999, 1, 1));
  const detail = $derived(`&noise=${noiseDb}&ms=${ms}&draw=${seed}`);
  const remember = () => rememberGps('bury', detail);

  let codes = $state.raw<Drawn[][] | null>(null);
  /** Where the satellite is, from the recording as it came. */
  let place = $state.raw<{ dopplerHz: number; codePhaseSamples: number } | null>(null);
  let error = $state('');
  let innerWidth = $state(1000);
  let running = false;
  let again = false;

  $effect(() => {
    if (receiver.isOpen) void compute(noiseDb, seed);
  });

  /** One computation at a time; the last values asked for always win. */
  async function compute(noise: number, draw: number) {
    if (running) {
      again = true;
      return;
    }
    running = true;
    try {
      place ??= await receiver.search(PRN);
      codes = await receiver.ask({
        type: 'bury',
        codes: [PRN, ...UNUSED],
        dopplerHz: place.dopplerHz,
        noiseDb: noise,
        seed: draw,
        columns: COLUMNS,
      });
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      running = false;
    }
    if (again) {
      again = false;
      void compute(noiseDb, seed);
    }
  }

  const mine = $derived(codes?.[0][ms - 1]);
  const other = $derived(
    codes
      ?.slice(1)
      .map((code) => code[ms - 1])
      .reduce((a, b) => (b.levelDb > a.levelDb ? b : a)),
  );
  const barDb = $derived(other ? other.levelDb + MARGIN_DB : 0);
  const rightPlace = $derived(
    mine && place ? Math.abs(mine.codePhaseSamples - place.codePhaseSamples) <= 1 : false,
  );
  const found = $derived(mine !== undefined && rightPlace && mine.levelDb > barDb);
  const times = $derived(10 ** (noiseDb / 10));
  const gap = $derived.by(() => {
    const above = (mine?.levelDb ?? 0) - (other?.levelDb ?? 0);
    return `${Math.abs(above).toFixed(1)} dB ${above < 0 ? 'below' : 'above'} the best wrong code`;
  });

  function draw(ctx: CanvasRenderingContext2D, width: number, height: number) {
    if (!mine || !other) return;
    const c = readColors(['--ink', '--user1', '--others', '--ink-soft'], ctx.canvas);
    const bar = 10 ** (barDb / 10);
    const full = Math.max(10 ** (mine.levelDb / 10), bar) * 1.05;
    const each = height / 2;
    const rows = [
      { data: mine, name: `Satellite ${PRN}’s code`, color: c['--user1'] },
      { data: other, name: 'Best of nine codes no GPS satellite uses', color: c['--others'] },
    ];
    rows.forEach(({ data, name, color }, r) => {
      const base = (r + 1) * each - 4;
      const y = (value: number) => base - (value / full) * (each - 30);
      ctx.beginPath();
      ctx.moveTo(0, base);
      data.heights.forEach((v, i) => ctx.lineTo(((i + 0.5) / COLUMNS) * width, y(v)));
      ctx.lineTo(width, base);
      ctx.fillStyle = color;
      ctx.globalAlpha = 0.35;
      ctx.fill();
      ctx.globalAlpha = 1;
      ctx.strokeStyle = r === 0 && found ? c['--ink'] : color;
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.strokeStyle = c['--ink-soft'];
      ctx.setLineDash([5, 5]);
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, y(bar));
      ctx.lineTo(width, y(bar));
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = c['--ink'];
      ctx.fillText(name, 0, r * each + 14);
    });
  }
</script>

<svelte:window bind:innerWidth />

<section aria-labelledby="bury">
  <h2 id="bury">Bury it. Then dig it out again.</h2>
  <p>
    {#if arrived}
      This is a real GPS recording with noise added on top. Satellite {PRN} is buried in it. Drag the
      second slider to listen for longer, and it comes back.
    {:else}
      Add noise to the same recording until satellite {PRN} sinks. Then listen for longer, and it comes
      back: noise averages out, a repeated code does not.
    {/if}
  </p>
  <div class="controls">
    <div class="field">
      <label for="noise">
        Total power: <output>
          {noiseDb === 0
            ? 'as recorded'
            : `${times.toFixed(times < 10 ? 1 : 0)} times the recording`}
        </output>
      </label>
      <input
        id="noise"
        type="range"
        min="0"
        max={MAX_NOISE_DB}
        bind:value={noiseDb}
        onchange={remember}
        aria-valuetext="{noiseDb} dB above the recording"
      />
    </div>
    <div class="field">
      <label for="ms">
        Listen for <output>{ms} {ms === 1 ? 'millisecond' : 'milliseconds'}</output>
      </label>
      <input
        id="ms"
        type="range"
        min="1"
        max={MAX_MS}
        bind:value={ms}
        onchange={remember}
        aria-valuetext="{ms} milliseconds"
      />
    </div>
  </div>

  {#if mine && other}
    <div class="story verdict" aria-live="polite">
      <p class="result">
        {#if found}
          Found, {gap}.
        {:else if rightPlace}
          In doubt: {gap}. The rule asks for {MARGIN_DB} dB above.
        {:else}
          Buried. The highest bump is not even in the right place.
        {/if}
      </p>
    </div>
    <Canvas
      height={innerWidth < 700 ? 260 : 340}
      {draw}
      label="Match at every delay, for satellite {PRN} and for the best of nine unused codes, at the same scale. Satellite {found
        ? 'found'
        : 'not found'}."
    />
    <p class="axis" aria-hidden="true">
      Delay, 0 to 1 ms. Same scale for both; the dashed line is the bar.
    </p>
    <div class="buttons">
      <button
        onclick={() => {
          seed++;
          remember();
        }}
        disabled={noiseDb === 0}
      >
        Draw new noise
      </button>
      <CopyLink scene="bury" {detail} />
    </div>
    <p class="soft">
      The noise added is simulated; the recording under it is real. In 200 draws with 16 times the
      total power (+12 dB), one millisecond never found the satellite and 32 always did.
      <a href="#lab">In the lab, the longer code plays the same part.</a>
    </p>
  {/if}
  {#if missing}
    <p role="alert">{missing}</p>
    <button class="primary" onclick={retry}>Try again</button>
  {:else if error}
    <p role="alert">{error}</p>
  {/if}
</section>

<style>
  .controls {
    display: grid;
    gap: 1rem 2.5rem;
  }
  .field {
    display: grid;
    gap: 0.35rem;
  }
  output {
    font-weight: 750;
  }
  .verdict {
    min-height: 1.6rem;
  }
  .buttons {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }
  @media (max-width: 40rem) {
    .verdict {
      min-height: 3.2rem;
    }
  }
  @media (min-width: 60rem) {
    .controls {
      grid-template-columns: 1fr 1fr;
    }
  }
</style>
