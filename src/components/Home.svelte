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
  import ChipEdge from './ChipEdge.svelte';

  interface Props {
    home: HomeState;
    /** Raises the other radios from silence once, to show what happens. */
    opening: boolean;
    onchange: (home: HomeState) => void;
    onshare: () => void;
    copied: boolean;
  }
  let { home, opening, onchange, onshare, copied }: Props = $props();

  /** Whoever follows a link to a message must see the message first. */
  const shared = location.hash.includes('&');
  let demo: HTMLElement;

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
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return;
        observer.disconnect();
        frame = requestAnimationFrame(step);
      },
      { threshold: 0.3 },
    );
    observer.observe(demo);
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
    };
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

  let pageWidth = $state(0);
  const intervals = $derived(pageWidth < 700 ? 2 : 4);
  const link = $derived(crowd(loudness));
  const trace = $derived(traceSignals(link, sigmaFromEbN0Db(MESSAGE_EBN0_DB), 1, intervals));
  /** The scale never changes, so that louder really looks louder. */
  const FULL_SCALE = 5.2;

  function draw(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const c = readColors(['--user1', '--others'], ctx.canvas);
    const middle = height / 2;
    const chip = width / (trace.nChips * intervals);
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
    ctx.globalAlpha = 0.4;
    ctx.fill();
    ctx.globalAlpha = 1;
    path(trace.received);
    ctx.strokeStyle = c['--others'];
    ctx.lineWidth = 1.5;
    ctx.stroke();
    path(trace.users[0]);
    ctx.strokeStyle = c['--user1'];
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  /** Drawn for the page, not data: [x, y, bit]. */
  const CLOUD = [
    [196, 30, 1],
    [214, 22, 1],
    [226, 38, 1],
    [204, 44, 1],
    [238, 26, 1],
    [218, 54, 1],
    [186, 58, 1],
    [230, 64, 1],
    [208, 70, 1],
    [246, 48, 1],
    [176, 40, 1],
    [198, 16, 1],
    [104, 30, -1],
    [86, 22, -1],
    [74, 38, -1],
    [96, 46, -1],
    [62, 28, -1],
    [82, 56, -1],
    [114, 60, -1],
    [70, 66, -1],
    [92, 72, -1],
    [54, 50, -1],
    [124, 42, -1],
    [102, 14, -1],
  ];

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

<svelte:window bind:innerWidth={pageWidth} />

<main>
  {#if !shared}
    <section class="band" aria-labelledby="gps-title">
      <div class="wrap hero">
        <div class="intro">
          <h1 id="gps-title" tabindex="-1">Dig a GPS satellite out of the noise</h1>
          <p>
            This is 10 thousandths of a second of real radio. The satellites were hidden under the
            noise. Your browser can find them, remove the loudest, and catch the one that is wrong.
          </p>
          <a class="button primary big" href="#gps=search">Look for satellites</a>
        </div>
        <a class="peaks" href="#gps=search" tabindex="-1" aria-hidden="true">
          <img src="./gps/seven.webp" width="1600" height="677" alt="" />
        </a>
      </div>
    </section>
  {/if}
  <ChipEdge />
  <section class="demo" aria-label="Live demo" bind:this={demo}>
    <div class="wrap stage">
      <div class="intro">
        <svelte:element this={shared ? 'h1' : 'h2'} class="title" tabindex="-1">
          Four radios talk at once. One is quiet.
        </svelte:element>
        <p>
          They share the same band at the same moment. Make the others louder, and see who can still
          read the quiet one.
        </p>
      </div>
      <div class="controls">
        <div class="field">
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
      </div>

      <div class="readers">
        {#each readers as reader (reader.name)}
          <div class="reader">
            <h3>{reader.name}</h3>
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
    </div>

    <figure>
      <Canvas
        height={150}
        {draw}
        label="What the antenna gets, with the quiet radio alone drawn on top at the same scale. The loudest radio has {times} times its power."
      />
      <figcaption class="wrap soft">
        <span><i class="key others"></i> what the antenna gets</span>
        <span><i class="key quiet"></i> the quiet radio inside it</span>
        <button onclick={onshare}>{copied ? 'Link copied' : 'Copy link to this message'}</button>
      </figcaption>
    </figure>
  </section>

  <div class="wrap rest">
    <p class="about">
      This is CDMA, the idea behind GPS and 3G phones. The demo above is not a recording: every
      character is simulated chip by chip in your browser, with noise. The detectors are the
      textbook ones, and their error rates are checked against theory.
    </p>
    <ul class="paths">
      <li>
        <a href={toHash(SCENES[0])}>
          <svg viewBox="0 0 300 90" aria-hidden="true">
            <path class="one" d="M0 34V12H40V34H60V12H80V34H120V12H180V34H200V12H220V34H300" />
            <path class="two" d="M0 56V78H20V56H60V78H100V56H140V78H160V56H220V78H260V56H300" />
          </svg>
          <span class="what">
            <strong>See how it works</strong>
            <span>
              Eight short steps, from one radio alone to a neural network, a jammer and radios out
              of step.
            </span>
          </span>
          <span class="go">Start the tour</span>
        </a>
      </li>
      <li>
        <a href="#lab">
          <svg viewBox="0 0 300 90" aria-hidden="true">
            <path class="axis" d="M150 6V84" />
            {#each CLOUD as [x, y, sent], i (i)}
              <circle class={sent > 0 ? 'one' : 'two'} cx={x} cy={y} r="4" />
            {/each}
          </svg>
          <span class="what">
            <strong>Try your own case</strong>
            <span>
              Up to 16 users, three families of codes, any power. Six receivers side by side.
            </span>
          </span>
          <span class="go">Open the free lab</span>
        </a>
      </li>
      <li>
        <a href="#check">
          <svg viewBox="0 0 300 90" aria-hidden="true">
            <path class="axis" d="M10 8C120 14 190 34 236 86" />
            <path class="one" d="M10 6C130 8 220 24 290 74" stroke-dasharray="7 5" />
            {#each [[60, 9], [120, 15], [180, 28], [236, 47]] as [x, y] (x)}
              <circle class="one" cx={x} cy={y} r="5" />
            {/each}
          </svg>
          <span class="what">
            <strong>Check your simulation</strong>
            <span>
              Paste the errors you counted. See whether your BER curve is right, how many dB it is
              off, and why it may be.
            </span>
          </span>
          <span class="go">Check a BER curve</span>
        </a>
      </li>
    </ul>
  </div>
</main>

<style>
  .hero {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    padding-top: 1.1rem;
  }
  .stage {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.5rem;
    padding-top: 2.25rem;
  }
  .intro {
    display: grid;
    gap: 0.75rem;
    justify-items: start;
  }
  .big {
    margin-top: 0.4rem;
    padding: 0.7rem 1.4rem;
    font-size: 1.125rem;
  }
  .peaks img {
    display: block;
    width: 100%;
    height: auto;
  }
  h1 {
    max-width: 14ch;
    font-size: clamp(2.1rem, 1.2rem + 4.2vw, 4.5rem);
    line-height: 1;
  }
  .title {
    font-size: clamp(1.6rem, 1.2rem + 1.9vw, 2.75rem);
    line-height: 1.08;
  }
  .intro p {
    max-width: 34rem;
    font-size: clamp(1rem, 0.95rem + 0.3vw, 1.2rem);
    color: var(--ink-soft);
  }
  .controls {
    display: grid;
    gap: 1rem 2.5rem;
  }
  .field {
    display: grid;
    gap: 0.35rem;
    align-content: start;
  }
  .field output {
    display: inline-block;
    min-width: 3.1ch;
    text-align: right;
    font-weight: 700;
  }
  #message {
    width: 100%;
    font-weight: 700;
  }
  .readers {
    display: grid;
    gap: 1.25rem;
  }
  .reader h3 {
    font-size: 1.0625rem;
  }
  .text {
    display: grid;
    grid-template-columns: repeat(20, minmax(0, 1fr));
    margin: 0.35rem 0;
    font-size: clamp(1.0625rem, 0.4rem + 3.1vw, 3rem);
    font-weight: 700;
    line-height: 1.3;
    text-align: center;
  }
  .text span {
    min-height: 1.3em;
    border-bottom: 3px solid transparent;
    white-space: pre;
  }
  .text .wrong {
    color: var(--danger);
    border-bottom-color: var(--danger);
  }
  .verdict {
    font-weight: 700;
  }
  figure {
    margin: 0;
    padding: 1rem 0 2rem;
    border-bottom: 1px solid var(--line);
  }
  figcaption {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.5rem 1.5rem;
    margin-top: 0.75rem;
  }
  figcaption button {
    margin-left: auto;
    color: var(--ink);
  }
  .key {
    display: inline-block;
    width: 1.1rem;
    border-top: 3px solid var(--others);
    vertical-align: middle;
  }
  .key.quiet {
    border-color: var(--user1);
  }
  .about {
    padding: 2rem 0 1.5rem;
  }
  .paths {
    margin: 0;
    padding: 0 0 3rem;
    list-style: none;
  }
  .paths a {
    display: grid;
    gap: 0.6rem;
    padding: 1.5rem 0;
    border-top: 1px solid var(--line);
    text-decoration: none;
  }
  .what {
    display: grid;
    gap: 0.25rem;
    max-width: 34rem;
  }
  .what strong {
    font-size: 1.375rem;
    line-height: 1.2;
  }
  .what span {
    color: var(--ink-soft);
  }
  .go {
    font-weight: 700;
    text-decoration: underline;
    text-underline-offset: 0.2em;
  }
  .paths a:hover .go {
    text-decoration-color: var(--user1);
    text-decoration-thickness: 3px;
  }
  .paths svg {
    width: 100%;
    max-width: 15rem;
    height: auto;
    fill: none;
    stroke-width: 3;
  }
  .paths .one {
    stroke: var(--user1);
  }
  .paths .two {
    stroke: var(--others);
  }
  .paths circle.one {
    fill: var(--user1);
  }
  .paths .axis {
    stroke: var(--ink);
    stroke-width: 2;
  }
  @media (max-width: 40rem) {
    /* Cut the empty margins of the plot so the numbers stay readable. */
    .peaks {
      overflow: hidden;
      margin-inline: -1rem;
    }
    .peaks img {
      width: 135%;
      margin-left: -22%;
    }
  }
  @media (max-width: 30rem) {
    figcaption button {
      margin-left: 0;
    }
  }
  @media (min-width: 60rem) {
    .hero {
      padding-top: 2.5rem;
    }
    /* The plot leaves its upper left empty, and the words stand there. */
    .peaks {
      margin-top: -9rem;
    }
    .intro {
      position: relative;
      z-index: 1;
    }
    .stage {
      padding-top: 3.5rem;
    }
    .controls {
      grid-template-columns: 1fr 1fr;
    }
    .paths a {
      grid-template-columns: 15rem minmax(0, 1fr) auto;
      align-items: center;
      gap: 3rem;
    }
  }
</style>
