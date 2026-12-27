<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import {
    findSubframe,
    PERIODS_PER_BIT,
    toBits,
    toUtc,
    WORD,
    WORDS_CHECKED,
    type Prompt,
    type Subframe,
  } from '../../core/gps/message';
  import { fetchRecording } from '../../lib/recordings';
  import { Receiver } from '../../lib/receiver.svelte';
  import { rememberGps } from '../../lib/url';
  import { readColors } from '../../lib/theme.svelte';
  import Canvas from '../Canvas.svelte';
  import CopyLink from './CopyLink.svelte';

  let { auto }: { auto: boolean } = $props();

  /** The loudest satellite of the dish recording. */
  const PRN = 6;
  /** What the first three words hold, in bits. IS-GPS-200, 20.3.3. */
  const FIELDS = [
    { word: 0, from: 0, to: 8, name: 'start marker' },
    { word: 1, from: 0, to: 17, name: 'time' },
    { word: 2, from: 0, to: 10, name: 'week' },
  ];

  let stage = $state<'closed' | 'working' | 'open'>('closed');
  let error = $state('');
  let prompt = $state.raw<Prompt | null>(null);
  let first = $state(0);
  let subframe = $state.raw<Subframe | null>(null);
  let sweep = $state(1);
  let receiver: Receiver | null = null;
  let frame = 0;
  onMount(() => {
    if (auto) void open();
  });
  onDestroy(() => {
    cancelAnimationFrame(frame);
    receiver?.destroy();
  });

  async function open() {
    stage = 'working';
    error = '';
    try {
      receiver = new Receiver();
      await receiver.open(await fetchRecording('dishLong'));
      const peak = await receiver.search(PRN);
      prompt = await receiver.ask({ type: 'follow', code: PRN, peak });
      const read = toBits(prompt);
      first = read.first;
      subframe = findSubframe(read.bits);
      if (!subframe) throw new Error('The message did not pass its own check');
      stage = 'open';
      rememberGps('clock');
      play();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      stage = 'closed';
    } finally {
      receiver?.destroy();
      receiver = null;
    }
  }

  function play() {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const start = performance.now();
    // As long as the satellite took to send it.
    const length = WORDS_CHECKED * WORD * PERIODS_PER_BIT;
    sweep = 0;
    const tick = (now: number) => {
      sweep = Math.min(Math.max((now - start) / length, 0), 1);
      if (sweep < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
  }

  const when = $derived(
    subframe?.week != null ? toUtc(subframe.week, subframe.timeOfWeekS, Date.now()) : null,
  );
  const date = $derived(
    when?.toLocaleDateString('en-GB', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      timeZone: 'UTC',
    }),
  );
  const time = $derived(when?.toISOString().slice(11, 19));

  function draw(ctx: CanvasRenderingContext2D, width: number, height: number) {
    if (!prompt || !subframe) return;
    const c = readColors(['--surface', '--ink', '--ink-soft', '--line', '--user1'], ctx.canvas);
    const rowHeight = height / WORDS_CHECKED;
    const perWord = WORD * PERIODS_PER_BIT;
    const begin = first + subframe.start * PERIODS_PER_BIT;
    const sign = subframe.inverted ? -1 : 1;
    let top = 0;
    for (let k = 0; k < WORDS_CHECKED * perWord; k++) {
      top = Math.max(top, Math.abs(prompt.re[begin + k]));
    }
    const shown = sweep * WORDS_CHECKED * perWord;
    for (const { word, from, to, name } of FIELDS) {
      const y = word * rowHeight;
      const x = (from / WORD) * width;
      const w = ((to - from) / WORD) * width;
      ctx.fillStyle = c['--surface'];
      ctx.fillRect(x, y + 20, w, rowHeight - 26);
      ctx.fillStyle = c['--ink'];
      ctx.fillText(name, x, y + 14);
    }
    for (let word = 0; word < WORDS_CHECKED; word++) {
      const middle = word * rowHeight + 20 + (rowHeight - 26) / 2;
      const reach = (rowHeight - 34) / 2;
      ctx.strokeStyle = c['--line'];
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(0, middle);
      ctx.lineTo(width, middle);
      ctx.stroke();
      ctx.strokeStyle = c['--user1'];
      ctx.lineWidth = 1.5;
      ctx.lineJoin = 'round';
      ctx.beginPath();
      for (let k = 0; k < perWord; k++) {
        if (word * perWord + k > shown) break;
        const value = prompt.re[begin + word * perWord + k] / top;
        ctx.lineTo((k / (perWord - 1)) * width, middle + sign * value * reach);
      }
      ctx.stroke();
    }
  }
</script>

<section aria-labelledby="clock">
  <h2 id="clock">Ask the satellite what time it is</h2>
  <p>
    Under its code, every satellite sends a message, 50 bits a second. When the signal flips, the
    bit flips. Follow satellite {PRN} through three seconds of the dish recording and the bits spell out
    a time and a week number.
  </p>
  {#if stage !== 'open'}
    <button class="primary" onclick={open} disabled={stage === 'working'}>
      Read its message (1.5 MB)
    </button>
    {#if stage === 'working'}<p class="result" aria-live="polite">Following satellite {PRN}</p>{/if}
  {:else if subframe}
    <Canvas
      height={300}
      {draw}
      label="The signal of satellite {PRN}, flipping between two levels: {WORDS_CHECKED} words of the message, with the start marker, the time and the week number."
    />
    <p class="axis" aria-hidden="true">Three lines of the message, 0.6 seconds each</p>
    <div class="story" aria-live="polite">
      {#if sweep === 1}
        <p class="time">{date}, {time} UTC</p>
        <p>
          That is when this piece of message left, not now. The satellite adds check bits to every
          line, and all {WORDS_CHECKED} lines pass.
        </p>
        <CopyLink scene="clock" />
      {/if}
    </div>
    <p class="soft">
      The week number starts again from 0 every 1,024 weeks, so we take the most recent match. GPS
      time runs 18 seconds ahead of UTC; those seconds come from us, not from this piece of message.
    </p>
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</section>

<style>
  .time {
    max-width: none;
    font-size: clamp(1.625rem, 1rem + 3.4vw, 3.5rem);
    font-weight: 750;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }
</style>
