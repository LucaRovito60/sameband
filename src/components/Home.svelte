<script lang="ts">
  import { onMount } from 'svelte';
  import { traceSignals } from '../lib/display';
  import {
    cleanMessage,
    crowd,
    MAX_CHARACTERS,
    MAX_LOUDNESS_DB,
    MESSAGE_EBN0_DB,
    transmit,
  } from '../lib/message';
  import { sigmaFromEbN0Db } from '../core/theory';
  import { readColors } from '../lib/theme.svelte';
  import type { HomeState } from '../lib/url';
  import { SCENES } from '../scenes/scenes';
  import { toHash } from '../lib/url';
  import Canvas from './Canvas.svelte';

  interface Props {
    home: HomeState;
    /** Raises the other radios from silence once, to show what happens. */
    opening: boolean;
    onchange: (home: HomeState) => void;
    onshare: () => void;
    copied: boolean;
  }
  let { home, opening, onchange, onshare, copied }: Props = $props();

  const OPENING_MS = 3200;
  const HOLD_MS = 700;
  /** While the opening runs, the loudness on screen; then the one in the state. */
  let ramp = $state<number | null>(null);
  let frame = 0;

  onMount(() => {
    if (!opening || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const target = home.loudnessDb;
    ramp = 0;
    let start: number | undefined;
    const step = (now: number) => {
      start ??= now;
      const t = (now - start - HOLD_MS) / OPENING_MS;
      if (t >= 1) {
        ramp = null;
        return;
      }
      ramp = Math.round(Math.max(0, t) * target);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  });

  function change(part: Partial<HomeState>) {
    cancelAnimationFrame(frame);
    const loudnessDb = ramp ?? home.loudnessDb;
    ramp = null;
    onchange({ ...home, loudnessDb, ...part });
  }

  const loudness = $derived(ramp ?? home.loudnessDb);
  const received = $derived(transmit(home.message, loudness));
  const times = $derived.by(() => {
    const power = 10 ** (loudness / 10);
    return power < 9.95 ? power.toFixed(1).replace('.0', '') : String(Math.round(power));
  });

  const INTERVALS = 2;
  const link = $derived(crowd(loudness));
  const trace = $derived(traceSignals(link, sigmaFromEbN0Db(MESSAGE_EBN0_DB), 1, INTERVALS));
  /** The scale never changes, so that louder really looks louder. */
  const FULL_SCALE = 5.2;

  function draw(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const c = readColors(['--ink', '--line', '--user1', '--others']);
    const middle = height / 2;
    const chip = width / (trace.nChips * INTERVALS);
    const path = (values: Float64Array) => {
      ctx.beginPath();
      values.forEach((v, t) => {
        const y = middle - (v / FULL_SCALE) * middle;
        ctx.lineTo(t * chip, y);
        ctx.lineTo((t + 1) * chip, y);
      });
    };
    path(trace.received);
    ctx.lineTo(width, middle);
    ctx.lineTo(0, middle);
    ctx.fillStyle = c['--others'];
    ctx.globalAlpha = 0.28;
    ctx.fill();
    ctx.globalAlpha = 1;
    path(trace.received);
    ctx.strokeStyle = c['--others'];
    ctx.lineWidth = 1.5;
    ctx.stroke();
    path(trace.users[0]);
    ctx.strokeStyle = c['--user1'];
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }

  const readers = $derived([
    {
      name: 'A simple receiver',
      how: 'It knows the quiet radio’s code and ignores the others.',
      text: received.simple,
    },
    {
      name: 'A multiuser receiver',
      how: 'Same antenna, same noise. It also knows the codes of the others, and removes them. This one is the decorrelator of step 5.',
      text: received.multiuser,
    },
  ]);
  const wrong = (text: string) => [...text].filter((ch, i) => ch !== home.message[i]).length;
  const verdict = (text: string) => {
    const n = wrong(text);
    return n === 0 ? 'every character right' : `${n} of ${text.length} wrong`;
  };
</script>

<main>
  <div class="intro">
    <h1 tabindex="-1">Four radios talk at once. One is quiet.</h1>
    <p>
      They share the same band at the same moment. Make the others louder, and see who can still
      read the quiet one.
    </p>
  </div>

  <section class="stage" aria-label="Live demo">
    <div class="message">
      <label for="message">The quiet radio sends (write what you like)</label>
      <input
        id="message"
        type="text"
        value={home.message}
        maxlength={MAX_CHARACTERS}
        autocomplete="off"
        autocapitalize="characters"
        spellcheck="false"
        oninput={(e) => {
          const message = cleanMessage(e.currentTarget.value);
          e.currentTarget.value = message;
          change({ message });
        }}
      />
    </div>
    <div class="field">
      <label for="loudness">
        The loudest radio has <output>{times}×</output> the power of the quiet one
      </label>
      <input
        id="loudness"
        type="range"
        min="0"
        max={MAX_LOUDNESS_DB}
        value={loudness}
        aria-valuetext="{times} times"
        oninput={(e) => change({ loudnessDb: e.currentTarget.valueAsNumber })}
      />
    </div>

    <div class="readers">
      {#each readers as reader (reader.name)}
        <div class="reader">
          <h2>{reader.name}</h2>
          <p class="visually-hidden">reads: {reader.text}</p>
          <div class="text" aria-hidden="true">
            {#each reader.text as ch, i (i)}
              <span class={{ wrong: ch !== home.message[i] }}>{ch}</span>
            {/each}
          </div>
          <p class="verdict">{verdict(reader.text)}</p>
          <p class="soft">{reader.how}</p>
        </div>
      {/each}
    </div>

    <figure>
      <Canvas
        height={110}
        {draw}
        label="What the antenna gets, with the quiet radio alone drawn on top at the same scale. The loudest radio has {times} times its power."
      />
      <figcaption class="soft">
        <span class="key others"></span> what the antenna gets
        <span class="key quiet"></span> the quiet radio inside it
      </figcaption>
    </figure>
  </section>

  <div class="next">
    <a class="button primary" href={toHash(SCENES[0])}>See how it works, in eight steps</a>
    <button onclick={onshare}>{copied ? 'Link copied' : 'Copy link to this message'}</button>
    <a class="button" href="#lab">Open the free lab</a>
    <a class="button" href="#check">Check your own BER curve</a>
  </div>
  <p class="soft">
    This is CDMA, the idea behind GPS and 3G phones. Nothing here is a recording: every character is
    simulated chip by chip in your browser, with noise. The detectors are the textbook ones, and
    their error rates are checked against theory.
  </p>
</main>

<style>
  main {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    max-width: 78rem;
    margin: 0 auto;
    padding: 0.5rem 1rem 3rem;
  }
  .intro {
    display: grid;
    gap: 0.6rem;
  }
  h1 {
    font-size: clamp(1.75rem, 1.2rem + 2.6vw, 3rem);
    font-weight: 750;
    letter-spacing: -0.02em;
    line-height: 1.1;
  }
  h1:focus {
    outline: none;
  }
  .intro p {
    font-size: clamp(1rem, 0.95rem + 0.3vw, 1.1875rem);
  }
  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.1rem;
    padding: 1.1rem;
    background: var(--surface);
    border-radius: 8px;
  }
  .field output {
    display: inline-block;
    min-width: 3.1ch;
    text-align: right;
    font-weight: 750;
  }
  .readers {
    display: grid;
    gap: 1.1rem;
  }
  h2 {
    font-size: 1.0625rem;
  }
  .text {
    display: grid;
    grid-template-columns: repeat(20, minmax(0, 1fr));
    margin: 0.35rem 0;
    font-size: clamp(1.0625rem, 0.5rem + 2.6vw, 2.25rem);
    font-weight: 700;
    line-height: 1.35;
    text-align: center;
  }
  .text span {
    min-height: 1.35em;
    border-bottom: 3px solid transparent;
    white-space: pre;
  }
  .text .wrong {
    color: var(--danger);
    border-bottom-color: var(--danger);
  }
  .verdict {
    font-weight: 650;
  }
  figure {
    margin: 0;
  }
  figcaption {
    margin-top: 0.4rem;
  }
  .key {
    display: inline-block;
    width: 1.1rem;
    border-top: 3px solid var(--others);
    vertical-align: middle;
  }
  .key.quiet {
    margin-left: 0.8rem;
    border-color: var(--user1);
  }
  .message {
    display: grid;
    gap: 0.35rem;
  }
  .next {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }
  .message input {
    width: 100%;
    font-weight: 650;
    min-height: 2.75rem;
    padding: 0.35rem 0.9rem;
    background: var(--surface);
    border: 1px solid var(--control);
    border-radius: 6px;
  }
  .button {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    padding: 0.35rem 1.1rem;
    border: 1px solid var(--control);
    border-radius: 6px;
    text-decoration: none;
  }
  .button.primary {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--surface);
  }
  @media (min-width: 48rem) {
    .stage {
      padding: 1.6rem;
    }
  }
</style>
