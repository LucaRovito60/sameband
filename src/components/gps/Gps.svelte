<script lang="ts">
  import { onDestroy, onMount } from 'svelte';
  import { DEFAULT_SEARCH } from '../../core/gps/acquisition';
  import { Receiver } from '../../lib/receiver.svelte';
  import ChipEdge from '../ChipEdge.svelte';
  import Bury from './Bury.svelte';
  import Clock from './Clock.svelte';
  import Loudest from './Loudest.svelte';
  import WrongOne from './WrongOne.svelte';
  import OwnFile from './OwnFile.svelte';
  import Search from './Search.svelte';

  /** The section to open and start, if any. */
  let { scene }: { scene: string } = $props();

  let started = $state(false);
  let missing = $state('');
  let first = $state<ReturnType<typeof Search>>();
  const patch = new Receiver();
  const dish = new Receiver({ ...DEFAULT_SEARCH, periods: 100 });
  /** The parts of this page, in the order they build on each other. */
  const PARTS = [
    { id: 'search', name: 'Find a satellite' },
    { id: 'bury', name: 'Bury it in noise' },
    { id: 'loudest', name: 'Remove the loudest' },
    { id: 'wrong-one', name: 'Catch the wrong one' },
    { id: 'clock', name: 'Read the time' },
    { id: 'own-file', name: 'Your own recording' },
  ];
  let current = $state('search');
  /** A part counts as reached when its top is this close to the top of the window. */
  const LINE_PX = 120;
  let chosenUntil = 0;
  const part = (id: string) => document.getElementById(id)?.closest('section, .first');

  /** Not through the hash: a new hash would start the page again. */
  function go(event: Event, id: string) {
    event.preventDefault();
    current = id;
    chosenUntil = performance.now() + 1000;
    part(id)?.scrollIntoView();
  }

  onMount(() => {
    document.getElementById(scene)?.closest('section')?.scrollIntoView();
    // The part in view is the last one whose top has passed the line. A part
    // chosen from the index stays chosen until the reader scrolls again.
    let queued = 0;
    const mark = () => {
      queued = 0;
      if (performance.now() < chosenUntil) return;
      let now = PARTS[0].id;
      for (const { id } of PARTS) {
        const element = part(id);
        if (element && element.getBoundingClientRect().top <= LINE_PX) now = id;
      }
      // The last parts are short and never reach the line.
      const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 2;
      current = atEnd ? PARTS[PARTS.length - 1].id : now;
    };
    const onScroll = () => {
      if (!queued) queued = requestAnimationFrame(mark);
    };
    addEventListener('scroll', onScroll, { passive: true });
    if (PARTS.some(({ id }) => id === scene)) {
      current = scene;
      chosenUntil = performance.now() + 1000;
    } else mark();
    return () => {
      removeEventListener('scroll', onScroll);
      cancelAnimationFrame(queued);
    };
  });
  onDestroy(() => {
    patch.destroy();
    dish.destroy();
  });
</script>

<main>
  <div class="band">
    <div class="wrap layout">
      <nav class="rail" aria-label="On this page">
        <ol>
          {#each PARTS as { id, name } (id)}
            <li>
              <a
                href="#gps={id}"
                aria-current={current === id ? 'true' : undefined}
                onclick={(event) => go(event, id)}
              >
                {name}
              </a>
            </li>
          {/each}
        </ol>
      </nav>
      <div class="open">
        <div class="first">
          <div class="intro">
            <h1 id="search" tabindex="-1">Find a satellite in the noise</h1>
            <p>A real radio recording, processed in your browser.</p>
            <p class={{ gone: started }}>
              GPS satellites are in it, each one weaker than the noise. Their codes dig them out.
            </p>
          </div>
          <Search
            receiver={patch}
            bind:this={first}
            bind:started
            bind:missing
            auto={scene === 'search'}
          />
        </div>
        <Bury receiver={patch} {missing} retry={() => void first?.open()} />
        <Loudest receiver={dish} auto={scene === 'loudest'} />
        <WrongOne receiver={patch} auto={scene === 'wrong-one'} />
        <Clock auto={scene === 'clock'} />
        <OwnFile />
        <footer>
          <p class="note">
            First recording: <a href="https://doi.org/10.5281/zenodo.6394603">
              Recording of GPS L1 signals
            </a>
            by Daniel Estévez, <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>,
            cut short and converted to 8 bits. Second: from
            <a href="https://github.com/ohmdsp/gps-acquisition">gps-acquisition</a> by David Ohm, MIT
            License, cut short and reduced to 8 bits or 1 bit. Orbits: International GNSS Service, by
            way of BKG. Coastlines: Natural Earth.
          </p>
        </footer>
      </div>
    </div>
  </div>
  <ChipEdge />
</main>

<style>
  .rail {
    display: none;
  }
  .first {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
  }
  @media (min-width: 68rem) {
    .layout {
      display: grid;
      grid-template-columns: 13rem minmax(0, 58rem);
      gap: 3rem;
      align-items: start;
    }
    .rail {
      display: block;
      position: sticky;
      top: 0;
      padding-top: 1.4rem;
    }
    ol {
      display: grid;
      margin: 0;
      padding: 0;
      list-style: none;
      counter-reset: part;
    }
    li {
      counter-increment: part;
    }
    .rail a {
      display: grid;
      grid-template-columns: 1.4rem 1fr;
      align-items: center;
      min-height: 2.5rem;
      padding-left: 0.9rem;
      border-left: 4px solid var(--line);
      color: var(--ink-soft);
      text-decoration: none;
    }
    .rail a::before {
      content: counter(part);
    }
    .rail a:hover {
      color: var(--ink);
    }
    /* The mark is one chip, like the thumb of a slider. */
    .rail a[aria-current] {
      border-left-color: var(--user1);
      color: var(--ink);
      font-weight: 700;
    }
  }
  footer {
    margin-top: 2rem;
  }
  footer p {
    max-width: 45rem;
  }
  .open :global(section) {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    margin-top: 3.5rem;
    padding-top: 2rem;
    border-top: 1px solid var(--line);
  }
  .open :global(section > h2) {
    font-size: clamp(1.5rem, 1.1rem + 2vw, 2.5rem);
    letter-spacing: -0.02em;
  }
  .open :global(.primary) {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    justify-self: start;
    min-height: 3.25rem;
    text-align: center;
    padding: 0.4rem 1.4rem;
    font-size: 1.125rem;
  }
  .open :global(.story) {
    display: grid;
    gap: 0.6rem;
    justify-items: start;
  }
  .open :global(.result) {
    font-size: 1.125rem;
    font-weight: 700;
  }
  .open :global(.note),
  .open :global(.axis) {
    max-width: none;
    color: var(--ink-soft);
    font-size: 0.875rem;
  }
  .open {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    padding-top: 0.9rem;
    padding-bottom: 1.75rem;
  }
  .intro {
    display: grid;
    gap: 0.5rem;
  }
  @media (max-width: 40rem) {
    .gone {
      display: none;
    }
  }
  h1 {
    font-size: clamp(1.75rem, 1.1rem + 3vw, 3.5rem);
    line-height: 1.02;
    letter-spacing: -0.03em;
  }
</style>
