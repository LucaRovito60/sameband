<script lang="ts">
  import { onDestroy, untrack } from 'svelte';
  import { geodetic, satelliteAt, type Orbit, type Vector } from '../../core/gps/orbit';
  import { locate, rms, type Fix, type Measure } from '../../core/gps/position';
  import { nearestCity } from '../../lib/cities';
  import { download } from '../../lib/recordings';
  import type { Receiver } from '../../lib/receiver.svelte';
  import CopyLink from './CopyLink.svelte';
  import { rememberGps } from '../../lib/url';
  import Sky from './Sky.svelte';
  import Speed from './Speed.svelte';

  let { receiver, auto }: { receiver: Receiver; auto: boolean } = $props();

  /** The measurements agree when they miss by less than this (m, rms). */
  const AGREE_M = 10;
  const HOP_MS = 350;

  let stage = $state<'closed' | 'working' | 'open'>('closed');
  let error = $state('');
  let land = $state.raw<number[][]>([]);
  let measures = $state.raw<Measure[]>([]);
  let startS = $state(0);
  let leftOut = $state<number | null>(null);
  let tried = $state.raw<number[]>([]);
  let hop = $state(0);
  let innerWidth = $state(1000);
  let timer: ReturnType<typeof setInterval> | undefined;
  onDestroy(() => clearInterval(timer));

  const code = $derived.by(() => new Map(measures.map((m) => [m.orbit.prn, m])));
  const withAll = $derived(measures.length ? locate(measures, startS) : null);
  const used = $derived(measures.filter((m) => m.orbit.prn !== leftOut));
  const fix = $derived.by((): Fix | null => (used.length ? locate(used, startS) : null));
  const miss = $derived(fix ? rms(fix.residuals) : 0);
  const solved = $derived(fix !== null && miss < AGREE_M);
  const residuals = $derived(new Map(used.map((m, i) => [m.orbit.prn, fix!.residuals[i]])));
  const widest = $derived(withAll ? Math.max(...withAll.residuals.map(Math.abs)) : 1);
  const city = $derived.by(() => {
    if (!fix) return null;
    const { lat, lon } = geodetic(fix.position);
    return nearestCity(lat, lon);
  });
  const moved = $derived(
    fix && withAll ? Math.hypot(...fix.position.map((v, j) => v - withAll.position[j])) : 0,
  );
  const satellites = $derived(
    measures.map(({ orbit }) => ({
      prn: orbit.prn,
      position: satelliteAt(orbit, startS).position,
      left: orbit.prn === leftOut,
    })),
  );
  const metres = (v: number) => (v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString('en'));

  $effect(() => {
    if (auto && receiver.isOpen) untrack(() => stage === 'closed' && void open());
  });

  async function json<T>(file: string): Promise<T> {
    return (await (await download(file)).json()) as T;
  }

  async function open() {
    stage = 'working';
    error = '';
    try {
      const [sky, coast] = await Promise.all([
        json<{ startS: number; orbits: Orbit[] }>('orbits.json'),
        json<number[][]>('land.json'),
      ]);
      land = coast;
      startS = sky.startS;
      measures = await Promise.all(
        sky.orbits.map(async (orbit) => {
          const peak = await receiver.search(orbit.prn);
          return { orbit, ...(await receiver.ask({ type: 'refine', code: orbit.prn, peak })) };
        }),
      );
      stage = 'open';
      rememberGps('wrong-one');
      play();
    } catch (e) {
      error = e instanceof Error ? e.message : String(e);
      stage = 'closed';
    }
  }

  /** Shows every step of the solution, from the first guess to the last. */
  function play() {
    const last = withAll!.path.length - 1;
    clearInterval(timer);
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
      hop = last;
      return;
    }
    hop = 0;
    timer = setInterval(() => {
      if (hop >= last) clearInterval(timer);
      else hop++;
    }, HOP_MS);
  }

  function toggle(prn: number) {
    leftOut = leftOut === prn ? null : prn;
    if (leftOut !== null && !tried.includes(prn)) tried = [...tried, prn];
    hop = Infinity;
  }
  const point = $derived.by((): Vector => {
    const path = hop === Infinity ? fix!.path : withAll!.path;
    return path[Math.min(hop, path.length - 1)];
  });
</script>

<svelte:window bind:innerWidth />

<section aria-labelledby="wrong-one">
  <h2 id="wrong-one">One of these satellites is wrong</h2>
  <p>
    Back to the first recording. How far each code has slipped tells how far away its satellite is.
    Add the orbits from a public archive, and the lines should meet where the antenna stood.
  </p>

  {#if stage !== 'open'}
    <button class="primary" onclick={open} disabled={stage === 'working' || !receiver.isOpen}>
      Draw the lines
    </button>
    {#if stage === 'working'}<p class="result" aria-live="polite">Measuring the delays</p>{/if}
  {:else if fix && withAll}
    <div class="split">
      <Sky
        {land}
        {satellites}
        {point}
        centre={withAll.position}
        height={innerWidth < 700 ? 280 : 460}
        label={`The Earth and ${satellites.length} satellites, to scale, with a line from each to the antenna${city && city.km <= 50 ? `, near ${city.name}` : ''}.`}
      />
      <div class="hunt">
        <div class="story" aria-live="polite">
          {#if leftOut === null}
            <p class="result">
              With all {measures.length}, they miss each other by {metres(miss)} m.
            </p>
            <p>One satellite is off. Leave one out and see if the others agree.</p>
          {:else if solved}
            <p class="result">
              Found it. Without {leftOut}, the other {used.length} agree to {metres(miss)} m.
            </p>
            <p>
              {used.length} measurements, five unknowns: {used.length === 6
                ? 'one independent check'
                : `${used.length - 5} independent checks`}. This is agreement, not accuracy.
            </p>
          {:else}
            <p class="result">
              Without {leftOut}, they still miss by {metres(miss)} m. Not this one.
            </p>
            <p>Try another.</p>
          {/if}
        </div>
        <ul>
          {#each measures as { orbit } (orbit.prn)}
            <li>
              <button aria-pressed={leftOut === orbit.prn} onclick={() => toggle(orbit.prn)}>
                <b>{orbit.prn}</b>
                <span class="bar" aria-hidden="true">
                  <span style:width="{(100 * Math.abs(residuals.get(orbit.prn) ?? 0)) / widest}%"
                  ></span>
                </span>
                <span class="value">
                  {#if leftOut === orbit.prn}
                    left out
                  {:else}
                    {metres(Math.abs(residuals.get(orbit.prn)!))} m
                    {#if tried.includes(orbit.prn) && !solved}<span class="soft">tried</span>{/if}
                  {/if}
                </span>
              </button>
            </li>
          {/each}
        </ul>
      </div>
    </div>
    {#if solved && leftOut !== null}
      <div class="story">
        <p>
          {#if code.get(leftOut)!.orbit.health !== 0}
            Satellite {leftOut} was itself warning receivers that day: its message carried health code
            {code.get(leftOut)!.orbit.health}, and only 0 means healthy. We found it without looking
            at that code.
          {/if}
          Without it, the point moved by {metres(moved)} m{#if city && city.km <= 50}, and the
            antenna is in the {city.name} area{/if}.
        </p>
      </div>
    {/if}
    <div><CopyLink scene="wrong-one" /></div>
    <p class="soft">
      33 thousandths of a second of radio. From outside come the orbits and the date and time, good
      to half a minute; no starting position. Bars show how far each satellite is from agreeing with
      the others. Expect the point to be off by tens of metres even when they agree: noise, geometry
      and the uncorrected ionosphere.
    </p>
    {#if solved && leftOut !== null && fix}
      <Speed {measures} position={fix.position} timeS={startS + fix.timeErrorS} {leftOut} />
    {/if}
  {/if}
  {#if error}<p role="alert">{error}</p>{/if}
</section>

<style>
  .split {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }
  .hunt {
    display: grid;
    gap: 0.8rem;
    align-content: center;
  }
  ul {
    display: grid;
    gap: 4px;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  li button {
    display: grid;
    grid-template-columns: 2rem minmax(0, 1fr) 6.5rem;
    gap: 0.6rem;
    align-items: center;
    width: 100%;
    min-height: 2.75rem;
    background: none;
    text-align: left;
  }
  li button[aria-pressed='true'] {
    border-style: dashed;
    border-color: var(--danger);
    color: var(--danger);
  }
  .bar {
    height: 0.75rem;
  }
  .bar span {
    display: block;
    height: 100%;
    min-width: 2px;
    background: var(--user1);
    border-radius: 0 3px 3px 0;
    transition: width 0.4s;
  }
  .value {
    text-align: right;
    white-space: nowrap;
  }
  @media (min-width: 60rem) {
    .split {
      grid-template-columns: minmax(0, 1.3fr) minmax(0, 1fr);
      gap: 2rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .bar span {
      transition: none;
    }
  }
</style>
