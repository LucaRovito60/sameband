<script lang="ts">
  import { onDestroy } from 'svelte';
  import { fault, type Fault } from '../../core/gps/quality';
  import { BYTES_PER_SAMPLE, decode, type SampleFormat } from '../../lib/recordings';
  import { COLUMNS, Receiver } from '../../lib/receiver.svelte';
  import CodeGrid from './CodeGrid.svelte';
  import RidgePlot, { type Ridges } from './RidgePlot.svelte';

  const FORMATS: { id: SampleFormat; name: string }[] = [
    { id: 'u8', name: '8-bit unsigned (rtl_sdr)' },
    { id: 'i8', name: '8-bit signed (hackrf_transfer)' },
    { id: 'i16', name: '16-bit signed' },
    { id: 'f32', name: '32-bit float (GNU Radio)' },
  ];
  const FAULTS: Record<Fault, string> = {
    constant: 'Every sample in this part of the file is the same, so there is nothing to search.',
    misread: 'Read this way, the numbers do not look like radio. Check the sample format.',
    tone: 'A few frequencies hold too much of the power in this file, so codes can’t be told apart. There may still be satellites in it.',
  };
  const MAX_DOPPLER = [6, 12, 60];

  let files = $state<FileList | undefined>();
  let format = $state<SampleFormat>('u8');
  let rateMhz = $state(2.048);
  let periods = $state(20);
  let maxKhz = $state(12);
  let receiver = $state.raw<Receiver | null>(null);
  let error = $state('');
  let innerWidth = $state(1000);
  onDestroy(() => receiver?.destroy());

  const file = $derived(files?.[0]);

  async function search(event: SubmitEvent) {
    event.preventDefault();
    if (!file || receiver?.searching) return;
    error = '';
    receiver?.destroy();
    receiver = null;
    try {
      const rateHz = Math.round(rateMhz * 1e6);
      if (rateHz % 1000 !== 0 || rateHz < 1.023e6 || rateHz > 2e7) {
        throw new Error('The sample rate must be between 1.023 and 20 MHz, in whole kHz.');
      }
      const bytes = (rateHz / 1000) * periods * BYTES_PER_SAMPLE[format];
      if (file.size < bytes) {
        throw new Error(
          `This file is too short: ${periods} ms at this rate take ${(bytes / 1000).toFixed(0)} kB.`,
        );
      }
      // The first milliseconds of a receiver are often still settling.
      const skip = Math.min(file.size - bytes, Math.floor(rateHz / 10) * BYTES_PER_SAMPLE[format]);
      const start = skip - (skip % BYTES_PER_SAMPLE[format]);
      const data = await file.slice(start, start + bytes).arrayBuffer();
      const samples = decode(data, format, rateHz);
      const wrong = fault(samples);
      if (wrong) throw new Error(FAULTS[wrong]);
      const next = new Receiver({ periods, maxDopplerHz: maxKhz * 1000 });
      receiver = next;
      await next.open(samples);
      await next.searchAll();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
    }
  }

  const ready = $derived(receiver !== null && !receiver.searching && receiver.barDb !== null);
  const ridges = $derived.by((): Ridges | null => {
    if (!receiver || !ready || receiver.found.length === 0) return null;
    const { found, peaks, rows } = receiver;
    const values = receiver.together(found);
    return {
      rows,
      columns: COLUMNS,
      values,
      full: values.reduce((a, b) => Math.max(a, b), 0),
      peaks: found.map((prn) => ({ ...receiver!.place(peaks[prn]!), text: String(prn) })),
    };
  });
</script>

<svelte:window bind:innerWidth />

<section aria-labelledby="own-file">
  <h2 id="own-file">Try your own recording</h2>
  <p>
    Any software radio tuned to 1575.42 MHz, with a GPS antenna under open sky, can make one. The
    file is read on this device and never uploaded.
  </p>
  <form onsubmit={search}>
    <label>
      Raw I/Q file
      <input type="file" bind:files />
    </label>
    <label>
      Sample format
      <select bind:value={format}>
        {#each FORMATS as { id, name } (id)}<option value={id}>{name}</option>{/each}
      </select>
    </label>
    <label>
      Sample rate (MHz)
      <input type="number" min="1.023" max="20" step="0.001" bind:value={rateMhz} required />
    </label>
    <label>
      Time to add up
      <select bind:value={periods}>
        {#each [10, 20, 50, 100] as ms (ms)}<option value={ms}>{ms} ms</option>{/each}
      </select>
    </label>
    <label>
      Doppler and tuning error
      <select bind:value={maxKhz}>
        {#each MAX_DOPPLER as khz (khz)}<option value={khz}>up to {khz} kHz</option>{/each}
      </select>
    </label>
    {#if maxKhz === 60 && periods >= 50}
      <p class="soft">A search this wide can take more than a minute.</p>
    {/if}
    <button class="primary" disabled={!file || receiver?.searching}>Look for satellites</button>
  </form>

  <div class="story" aria-live="polite">
    {#if error}
      <p role="alert">{error}</p>
    {:else if receiver && !ready}
      <p class="result">Trying the codes: {Math.round(receiver.progress * 100)}%</p>
    {:else if receiver && receiver.found.length > 0}
      <p class="result">
        {receiver.found.length === 1 ? '1 satellite' : `${receiver.found.length} satellites`} found
      </p>
    {:else if receiver}
      <p class="result">No satellite clears the bar.</p>
      <p>
        Check the format and the sample rate first. Then try more time, or a wider search: cheap
        radios can be off by tens of kHz.
      </p>
    {/if}
  </div>
  {#if receiver && !error}
    {#if ridges}
      <RidgePlot
        {ridges}
        height={innerWidth < 700 ? 250 : 430}
        label="One peak for each satellite found: {receiver.found.join(', ')}."
      />
    {/if}
    <CodeGrid {receiver} />
    {#if receiver.barDb !== null}
      <p class="soft">
        Codes no GPS satellite uses reach {receiver.chanceDb!.toFixed(1)} dB above the typical level;
        a satellite must beat {receiver.barDb.toFixed(1)} dB.
      </p>
    {/if}
  {/if}
</section>

<style>
  form {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(100%, 13rem), 1fr));
    gap: 1rem;
    align-items: end;
  }
  label {
    display: grid;
    gap: 0.3rem;
  }
  input,
  select {
    width: 100%;
    min-width: 0;
  }
</style>
