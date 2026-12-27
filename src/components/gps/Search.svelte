<script lang="ts">
  import { onMount } from 'svelte';
  import { DOPPLER_STEP_HZ, type Samples } from '../../core/gps/acquisition';
  import { SATELLITES } from '../../core/gps/cacode';
  import { Fft } from '../../core/gps/fft';
  import { fetchRecording } from '../../lib/recordings';
  import type { Receiver } from '../../lib/receiver.svelte';
  import type { CodeName, Growth } from '../../workers/gps';
  import RidgePlot, { type Ridges } from './RidgePlot.svelte';

  interface Props {
    receiver: Receiver;
    /** True once the first button has been pressed. */
    started: boolean;
  }
  let { receiver, started = $bindable() }: Props = $props();

  const FIRST = 12;
  const WRONG: CodeName = 'u0';
  const FRAME_MS = 170;
  const COLUMNS = 360;

  let samples: Samples | null = null;
  let raw = $state.raw<Ridges | null>(null);
  /** What the plot shows: one code, or all those found laid over each other. */
  let shown = $state.raw<{ code: CodeName | 'found'; growth: Growth } | null>(null);
  let frame = $state(0);
  /** The first satellite sets the scale of every plot after it. */
  let full = $state(0);
  let stage = $state<'raw' | 'satellite' | 'wrong' | 'all'>('raw');
  let busy = $state(false);
  let error = $state('');
  let innerWidth = $state(1000);
  let timer: ReturnType<typeof setInterval> | undefined;

  onMount(() => {
    void attempt(async () => {
      samples = await fetchRecording('patch');
      raw = spectra(samples);
      await receiver.open(samples);
    });
    return () => clearInterval(timer);
  });

  async function attempt(work: () => Promise<void>) {
    busy = true;
    error = '';
    try {
      await work();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    } finally {
      busy = false;
    }
  }

  const highest = (values: Float32Array) => values.reduce((a, b) => Math.max(a, b), 0);

  /** The recording as it is: one spectrum per millisecond. */
  function spectra(x: Samples): Ridges {
    const n = x.sampleRateHz / 1000;
    const rows = Math.floor(x.re.length / n);
    const fft = new Fft(n);
    const values = new Float32Array(rows * COLUMNS);
    for (let row = 0; row < rows; row++) {
      const re = Float64Array.from(x.re.subarray(row * n, (row + 1) * n));
      const im = Float64Array.from(x.im.subarray(row * n, (row + 1) * n));
      fft.forward(re, im);
      for (let i = 0; i < n; i++) {
        const bin = (i + n / 2) % n;
        values[row * COLUMNS + Math.floor((i * COLUMNS) / n)] += re[bin] ** 2 + im[bin] ** 2;
      }
    }
    for (let i = 0; i < values.length; i++) values[i] = Math.sqrt(values[i]);
    return { rows, columns: COLUMNS, values, full: highest(values), peaks: [] };
  }

  async function show(code: CodeName) {
    if (!receiver.peaks[code]) {
      const peak = await receiver.ask({ type: 'search', code });
      receiver.peaks = { ...receiver.peaks, [code]: peak };
    }
    const growth = await receiver.ask({ type: 'growth', code, columns: COLUMNS });
    const last = growth.frames.length - 1;
    if (full === 0) full = highest(growth.frames[last]);
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    shown = { code, growth };
    frame = calm ? last : 0;
    await new Promise<void>((resolve) => {
      const step = () => {
        if (frame >= last) {
          clearInterval(timer);
          resolve();
        } else frame++;
      };
      clearInterval(timer);
      timer = setInterval(step, FRAME_MS);
    });
  }

  /** Every code found, in one landscape: the highest match of any of them. */
  async function overlay() {
    if (receiver.found.length === 0) return;
    const all = await Promise.all(
      receiver.found.map((code) => receiver.ask({ type: 'growth', code, columns: COLUMNS })),
    );
    const { rows, columns, frames } = all[0];
    const last = frames.length - 1;
    const values = frames[last].map((_, i) =>
      all.reduce((top, g) => Math.max(top, g.frames[last][i]), 0),
    );
    shown = { code: 'found', growth: { rows, columns, frames: [values] } };
    frame = 0;
  }

  function next() {
    started = true;
    if (stage === 'raw') {
      stage = 'satellite';
      void attempt(() => show(FIRST));
    } else if (stage === 'satellite') {
      stage = 'wrong';
      void attempt(() => show(WRONG));
    } else {
      stage = 'all';
      void attempt(async () => {
        await receiver.searchAll();
        await overlay();
      });
    }
  }

  const db = (value: number) => `${value.toFixed(1)} dB`;
  const done = $derived(shown !== null && frame === shown.growth.frames.length - 1);
  const peak = $derived(shown && shown.code !== 'found' ? receiver.peaks[shown.code] : undefined);
  const ms = $derived(shown?.code === 'found' ? receiver.options.periods : frame + 1);

  const ridges = $derived.by((): Ridges | null => {
    if (!shown) return raw;
    const { rows, columns, frames } = shown.growth;
    const { found, options, peaks } = receiver;
    const together = shown.code === 'found';
    let named: number[] = [];
    if (together) named = found;
    else if (typeof shown.code === 'number') {
      if (stage !== 'all' || found.includes(shown.code)) named = [shown.code];
    }
    const periodSamples = samples!.sampleRateHz / 1000;
    return {
      rows,
      columns,
      values: frames[frame],
      full,
      peaks: named.map((prn) => {
        const { dopplerHz, codePhaseSamples, peakToMedianDb } = peaks[prn]!;
        return {
          row: Math.round((dopplerHz + options.maxDopplerHz) / DOPPLER_STEP_HZ),
          column: Math.floor((codePhaseSamples * columns) / periodSamples),
          text: together ? String(prn) : done ? db(peakToMedianDb) : '',
        };
      }),
    };
  });

  const plotName = $derived.by(() => {
    if (!shown) return '33 ms of radio, one line per millisecond';
    const what =
      shown.code === 'found'
        ? `The ${receiver.found.length} codes found, laid over each other`
        : typeof shown.code === 'number'
          ? `Satellite ${shown.code}’s code`
          : 'A code nobody uses';
    return `${what}, ${ms} ms`;
  });

  const tiles = $derived(
    Array.from({ length: SATELLITES }, (_, i) => {
      const prn = i + 1;
      const level = receiver.peaks[prn]?.peakToMedianDb;
      const found = receiver.found.includes(prn);
      const state = found ? `, found, ${db(level!)}` : level === undefined ? '' : ', not found';
      return { prn, found, level, label: `Satellite ${prn}${state}` };
    }),
  );
  const button = $derived(
    {
      raw: `Look for satellite ${FIRST}`,
      satellite: 'Now try a wrong code',
      wrong: 'Try all 32 codes',
      all: '',
    }[stage],
  );
</script>

<svelte:window bind:innerWidth />

<div class="stage">
  <div class="plot">
    <p class="name" aria-hidden="true">{plotName}</p>
    {#if ridges}
      <RidgePlot
        {ridges}
        height={innerWidth < 700 ? 250 : 430}
        label={!shown
          ? 'Spectra of the recording: noise at every frequency, and one narrow line of interference.'
          : `Match between the recording and the code, at every delay and Doppler shift. ${peak ? `The highest point is ${db(peak.peakToMedianDb)} above the typical level.` : `One peak for each satellite found: ${receiver.found.join(', ')}.`}`}
      />
    {:else}
      <div class="empty">{error || 'Downloading the recording, 260 kB'}</div>
    {/if}
    <p class="axis" aria-hidden="true">
      {#if shown}
        <span>delay 0</span><span>back to front: Doppler −6 to +6 kHz</span><span>1 ms</span>
      {:else}
        <span>−2 MHz</span><span>1575.42 MHz</span><span>+2 MHz</span>
      {/if}
    </p>
  </div>

  {#if button}
    <button class="primary" onclick={next} disabled={!raw || busy}>{button}</button>
  {/if}

  <div class="story" aria-live="polite">
    {#if stage === 'raw'}
      <p>
        The narrow line is not a satellite. It is interference, and we don’t know where it comes
        from.
      </p>
    {:else if stage === 'satellite'}
      {#if done && peak}
        <p class="result">
          Found. The peak is {db(peak.peakToMedianDb)} above the typical level after {ms} thousandths
          of a second.
        </p>
      {/if}
      <p>
        Every GPS satellite repeats its own pattern of 1,023 steps, a thousand times a second. We
        slide a copy of satellite {FIRST}’s pattern along the recording and add up the matches.
      </p>
    {:else if stage === 'wrong'}
      {#if done && peak}
        <p class="result">Nothing stands out. The highest bump is {db(peak.peakToMedianDb)}.</p>
      {/if}
      <p>
        No GPS satellite uses this code. Same recording, same arithmetic, same scale. Only the code
        has changed.
      </p>
    {:else if receiver.barDb !== null && !receiver.searching}
      <p class="result">
        {receiver.found.length} satellites, on the same frequency at the same moment. Only their codes
        tell them apart.
      </p>
    {:else}
      <p class="result">Trying the codes: {receiver.tried} of {SATELLITES}</p>
    {/if}
    {#if error && raw}<p role="alert">{error}</p>{/if}
  </div>

  {#if stage === 'all'}
    <div class="grid" role="group" aria-label="The 32 codes. Press one to see its plot.">
      {#each tiles as { prn, found, level, label } (prn)}
        <button
          class={{ found, tried: level !== undefined }}
          aria-pressed={shown?.code === prn}
          aria-label={label}
          disabled={busy}
          onclick={() => attempt(() => show(prn))}
        >
          <b>{prn}</b>
          <span>{found ? level!.toFixed(1) : ' '}</span>
        </button>
      {/each}
    </div>
    {#if receiver.barDb !== null}
      <p class="soft">
        A square lights up only if its code beats the best of nine codes nobody uses by 3 dB. Those
        reach {db(receiver.chanceDb!)} above the typical level, so the bar is at {db(
          receiver.barDb,
        )}. Press a square to see its plot.
      </p>
    {/if}
  {/if}
</div>

<style>
  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }
  .name {
    max-width: none;
    font-weight: 650;
  }
  .axis {
    display: flex;
    justify-content: space-between;
    max-width: none;
    color: var(--ink-soft);
    font-size: 0.875rem;
  }
  .empty {
    display: grid;
    place-items: center;
    height: 250px;
    color: var(--ink-soft);
  }
  .story {
    display: grid;
    gap: 0.6rem;
    justify-items: start;
  }
  .result {
    font-size: 1.125rem;
    font-weight: 700;
  }
  .primary {
    justify-self: start;
    font-size: 1.125rem;
    min-height: 3.25rem;
    padding: 0.4rem 1.4rem;
  }
  .grid {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 4px;
  }
  .grid button {
    display: grid;
    align-content: center;
    min-height: 3.25rem;
    padding: 0.2rem;
    background: none;
    border-color: var(--line);
    color: var(--control);
    line-height: 1.25;
  }
  .grid button:disabled {
    opacity: 1;
  }
  .grid button.tried {
    color: var(--ink-soft);
  }
  .grid button.found {
    background: var(--user1);
    border-color: var(--user1);
    color: var(--on-accent);
  }
  .grid button[aria-pressed='true'] {
    outline: 3px solid var(--ink);
    outline-offset: 1px;
  }
  .grid span {
    font-size: 0.8125rem;
  }
  @media (min-width: 60rem) {
    .grid {
      grid-template-columns: repeat(16, minmax(0, 1fr));
    }
  }
</style>
