<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { fetchRecording } from '../../lib/recordings';
  import { COLUMNS, PRNS, type Receiver } from '../../lib/receiver.svelte';
  import { rememberGps } from '../../lib/url';
  import CodeGrid from './CodeGrid.svelte';
  import CopyLink from './CopyLink.svelte';
  import RidgePlot, { type Ridges } from './RidgePlot.svelte';

  let { receiver, auto }: { receiver: Receiver; auto: boolean } = $props();

  let stage = $state<'closed' | 'searching' | 'before' | 'removing' | 'after'>('closed');
  let error = $state('');
  let loudest = $state(0);
  /** Levels before the removal, to compare. */
  let before = $state({ found: 0, chanceDb: 0 });
  let values = $state.raw<Float32Array | null>(null);
  let full = $state(1);
  let labels = $state.raw<number[]>([]);
  let innerWidth = $state(1000);
  let frame = 0;
  onMount(() => {
    if (auto) void open();
  });
  onDestroy(() => cancelAnimationFrame(frame));

  /** Calls `step` with 0 to 1, or only with 1 if motion is not wanted. */
  function animate(ms: number, step: (t: number) => void): Promise<void> {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      step(1);
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      const start = performance.now();
      const tick = (now: number) => {
        const t = Math.min(Math.max((now - start) / ms, 0), 1);
        step(t * t * (3 - 2 * t));
        if (t < 1) frame = requestAnimationFrame(tick);
        else resolve();
      };
      frame = requestAnimationFrame(tick);
    });
  }

  const top = (v: Float32Array) => v.reduce((a, b) => Math.max(a, b), 0);

  async function open() {
    stage = 'searching';
    error = '';
    try {
      await receiver.open(await fetchRecording('dish'));
      await receiver.searchAll();
      loudest = receiver.found[0];
      before = { found: receiver.found.length, chanceDb: receiver.chanceDb! };
      values = receiver.together(PRNS);
      full = top(values);
      labels = [loudest];
      stage = 'before';
      rememberGps('loudest');
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      stage = 'closed';
    }
  }

  async function remove() {
    stage = 'removing';
    error = '';
    try {
      const old = values!;
      const tower = full;
      await receiver.remove(loudest);
      labels = [];
      await receiver.searchAll();
      const others = PRNS.filter((prn) => prn !== loudest);
      const left = receiver.together(others);
      const target = top(left) * 1.15;
      // First the same landscape, closer: then the satellite goes, at that same scale.
      await animate(1400, (t) => (full = tower * (target / tower) ** t));
      await animate(1400, (t) => (values = old.map((v, i) => v + t * (left[i] - v))));
      labels = receiver.found.filter((prn) => prn !== loudest);
      zoom = tower / target;
      stage = 'after';
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      stage = 'before';
    }
  }

  let zoom = $state(1);
  const ridges = $derived.by((): Ridges | null =>
    values
      ? {
          rows: receiver.rows,
          columns: COLUMNS,
          values,
          full,
          peaks: labels
            .filter((prn) => receiver.peaks[prn])
            .map((prn) => ({ ...receiver.place(receiver.peaks[prn]!), text: String(prn) })),
        }
      : null,
  );
  const others = $derived(receiver.found.filter((prn) => prn !== loudest));
  const db = (value: number) => `${value.toFixed(1)} dB`;
  const list = (prns: number[]) =>
    new Intl.ListFormat('en').format([...prns].sort((a, b) => a - b).map(String));
</script>

<svelte:window bind:innerWidth />

<section aria-labelledby="loudest">
  <h2 id="loudest">One satellite drowns the others</h2>
  <p>
    A second recording, from a dish antenna aimed at the sky. A dish hears best in one direction, so
    one satellite is far louder than the rest, and its leftovers make false bumps under every other
    code.
  </p>

  {#if ridges}
    <RidgePlot
      {ridges}
      height={innerWidth < 700 ? 270 : 460}
      label={stage === 'after'
        ? `With satellite ${loudest} removed, peaks stand out for satellites ${list(others)}.`
        : `The best match of any of the 32 codes. Satellite ${loudest} towers over everything.`}
    />
    <p class="axis" aria-hidden="true">
      {#if stage === 'after'}
        All 32 codes, {receiver.options.periods} ms. Heights magnified {zoom.toFixed(0)} times. Bumps
        without a number do not clear the bar
      {:else}
        All 32 codes laid over each other, {receiver.options.periods} ms
      {/if}
    </p>
  {/if}

  {#if stage === 'closed'}
    <button class="primary" onclick={open}>Listen to the dish (400 kB)</button>
  {:else if stage === 'before' || stage === 'removing'}
    <button class="primary" onclick={remove} disabled={stage === 'removing'}>
      Remove satellite {loudest}
    </button>
  {/if}

  <div class="story" aria-live="polite">
    {#if stage === 'searching'}
      <p class="result">Trying the codes: {Math.round(receiver.progress * 100)}%</p>
    {:else if stage === 'before'}
      <p class="result">
        {before.found === 1 ? 'Only one satellite clears' : `${before.found} satellites clear`} the bar.
        Even codes no GPS satellite uses reach {db(before.chanceDb)}.
      </p>
      <p>
        We know the code of satellite {loudest}. So we can measure its signal, rebuild it, and
        subtract it from the recording.
      </p>
    {:else if stage === 'removing'}
      <p class="result">
        {#if receiver.searching}
          Satellite {loudest} is gone. Trying the codes again: {Math.round(
            receiver.progress * 100,
          )}%
        {:else if receiver.progress < 1}
          Subtracting satellite {loudest}
        {:else}
          Same recording, without satellite {loudest}
        {/if}
      </p>
    {:else if stage === 'after'}
      <p class="result">
        {others.length} more satellites were there all along: {list(others)}.
      </p>
      <p>
        Codes no GPS satellite uses now reach {db(receiver.chanceDb!)} instead of {db(
          before.chanceDb,
        )}. The rule for the bar is still the same: 3 dB above them.
      </p>
      <p>
        This is the near-far problem, on a real signal, and the cure is called successive
        interference cancellation. <a href="#lab">In the lab you can cause it yourself.</a>
      </p>
      <CopyLink scene="loudest" />
    {/if}
    {#if error}<p role="alert">{error}</p>{/if}
  </div>

  {#if stage !== 'closed' && stage !== 'removing'}
    <CodeGrid {receiver} removed={stage === 'after' ? [loudest] : []} />
  {/if}
  {#if stage === 'after'}
    <p class="soft">
      An ordinary GPS antenna hears the whole sky, and its satellites arrive with similar strength.
      This gap comes from the dish.
    </p>
  {/if}
</section>
