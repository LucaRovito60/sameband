<script lang="ts">
  import { onMount } from 'svelte';
  import type { Samples } from '../../core/gps/acquisition';
  import { SATELLITES } from '../../core/gps/cacode';
  import { Fft } from '../../core/gps/fft';
  import { fetchRecording } from '../../lib/recordings';
  import { COLUMNS, type Receiver } from '../../lib/receiver.svelte';
  import type { CodeName, Growth } from '../../workers/gps';
  import CodeGrid from './CodeGrid.svelte';
  import RidgePlot, { type Ridges } from './RidgePlot.svelte';

  interface Props {
    receiver: Receiver;
    /** True once the first button has been pressed. */
    started: boolean;
    /** Presses the first button by itself. */
    auto: boolean;
    /** Why the recording is not there, if it is not. */
    missing: string;
  }
  let { receiver, started = $bindable(), auto, missing = $bindable() }: Props = $props();

  const FIRST = 12;
  const WRONG: CodeName = 'u0';
  const FRAME_MS = 170;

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
    void open();
    return () => clearInterval(timer);
  });

  export async function open() {
    await attempt(async () => {
      const samples = await fetchRecording('patch');
      raw = spectra(samples);
      await receiver.open(samples);
    });
    missing = raw ? '' : error;
    if (auto && raw) {
      // Long enough to see what the recording looks like.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      if (stage === 'raw') next();
    }
  }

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
    const line = { row: 0, column: 0, text: 'interference', quiet: true };
    for (let i = 0; i < COLUMNS; i++) if (values[i] > values[line.column]) line.column = i;
    return { rows, columns: COLUMNS, values, full: highest(values), peaks: [line] };
  }

  async function show(code: CodeName) {
    await receiver.search(code);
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
  function overlay() {
    if (receiver.found.length === 0) return;
    const frames = [receiver.together(receiver.found)];
    shown = { code: 'found', growth: { rows: receiver.rows, columns: COLUMNS, frames } };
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
        overlay();
      });
    }
  }

  /** Not through the hash: that is where the page itself is written. */
  function toNext(event: Event) {
    event.preventDefault();
    document.getElementById('bury')?.scrollIntoView();
  }

  /** A level in dB as a plain ratio. */
  const times = (value: number) => (10 ** (value / 10)).toFixed(value < 10 ? 1 : 0);
  const db = (value: number) => `${value.toFixed(1)} dB`;
  const done = $derived(shown !== null && frame === shown.growth.frames.length - 1);
  const peak = $derived(shown && shown.code !== 'found' ? receiver.peaks[shown.code] : undefined);
  const ms = $derived(shown?.code === 'found' ? receiver.options.periods : frame + 1);

  const ridges = $derived.by((): Ridges | null => {
    if (!shown) return raw;
    const { rows, columns, frames } = shown.growth;
    const { found, peaks } = receiver;
    const together = shown.code === 'found';
    let named: number[] = [];
    if (together) named = found;
    else if (typeof shown.code === 'number') {
      if (stage !== 'all' || found.includes(shown.code)) named = [shown.code];
    }
    return {
      rows,
      columns,
      values: frames[frame],
      full,
      peaks: named.map((prn) => ({
        ...receiver.place(peaks[prn]!),
        text: together ? String(prn) : done ? db(peaks[prn]!.peakToMedianDb) : '',
      })),
    };
  });

  const plotName = $derived.by(() => {
    if (!shown) return '33 ms of radio, one line per millisecond';
    const what =
      shown.code === 'found'
        ? `${receiver.found.length} searches, drawn together`
        : typeof shown.code === 'number'
          ? `Satellite ${shown.code}’s code`
          : 'A code no GPS satellite uses';
    return `${what}, ${ms} ms`;
  });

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
          ? 'Spectra of the recording: noise at every frequency, and two narrow lines of interference.'
          : `Match between the recording and the code, at every delay and Doppler shift. ${peak ? `The highest point is ${db(peak.peakToMedianDb)} above the typical level.` : `One peak for each satellite found: ${receiver.found.join(', ')}.`}`}
      />
    {:else}
      <div class="empty" style:height="{innerWidth < 700 ? 250 : 430}px">
        {error || 'Downloading the recording, 260 kB'}
      </div>
    {/if}
    <p class="axis" aria-hidden="true">
      {#if shown}
        <span>delay 0</span><span>Doppler −6 to +6 kHz, back to front</span><span>1 ms</span>
      {:else}
        <span>−2 MHz</span><span>1575.42 MHz</span><span>+2 MHz</span>
      {/if}
    </p>
  </div>

  <p class="note">
    {#if shown}Height shows power; labels are in dB above the typical level.{/if}
    Recording by Daniel Estévez, March 2022,
    <a href="https://doi.org/10.5281/zenodo.6394603">CC BY 4.0</a>.
  </p>

  {#if error && !raw}
    <button class="primary" onclick={open} disabled={busy}>Try again</button>
  {:else if button}
    <button class="primary" onclick={next} disabled={!raw || busy}>{button}</button>
  {/if}

  <div class="story" aria-live="polite">
    {#if stage === 'raw'}
      <p>
        The narrow lines are not satellites. They are interference, and we don’t know where it comes
        from.
      </p>
    {:else if stage === 'satellite'}
      {#if done && peak}
        <p class="result">
          Found. The peak is {times(peak.peakToMedianDb)} times the typical level, after {ms} thousandths
          of a second.
        </p>
      {/if}
      <p>
        Every GPS satellite repeats its own pattern of 1,023 steps, a thousand times a second. We
        slide a copy of satellite {FIRST}’s pattern along the recording and add up the matches.
      </p>
    {:else if stage === 'wrong'}
      {#if done && peak}
        <p class="result">
          Nothing stands out. The highest bump is {times(peak.peakToMedianDb)} times the typical level.
        </p>
      {/if}
      <p>
        No GPS satellite uses this code. Same recording, same arithmetic, same scale. Only the code
        has changed.
      </p>
    {:else if receiver.barDb !== null && !receiver.searching}
      <p class="result">
        {receiver.found.length} satellites, all transmitting on 1575.42 MHz at once.
      </p>
      <p>Motion shifts each one slightly. Its code picks it out.</p>
      <a class="button primary" href="#bury" onclick={toNext}>
        Next: bury satellite {FIRST} yourself
      </a>
    {:else}
      <p class="result">Trying the codes: {receiver.tried} of {SATELLITES}</p>
    {/if}
    {#if error && raw}<p role="alert">{error}</p>{/if}
  </div>

  {#if stage === 'all'}
    <CodeGrid
      {receiver}
      disabled={busy}
      pressed={typeof shown?.code === 'number' ? shown.code : null}
      onpress={(prn) => attempt(() => show(prn))}
    />
    {#if receiver.barDb !== null}
      <p class="soft">
        A square lights up only if its code beats the best of nine codes no GPS satellite uses by 3
        dB. Those reach {db(receiver.chanceDb!)} above the typical level, so the bar is at {db(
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
  }
  .empty {
    display: grid;
    place-items: center;
    color: var(--ink-soft);
  }
</style>
