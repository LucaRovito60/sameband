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
  onMount(() => document.getElementById(scene)?.closest('section')?.scrollIntoView());
  onDestroy(() => {
    patch.destroy();
    dish.destroy();
  });
</script>

<main>
  <div class="band">
    <div class="wrap open">
      <div class="intro">
        <h1 tabindex="-1">Find a satellite in the noise</h1>
        <p>Real radio recording, processed in your browser.</p>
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
          <a href="https://github.com/ohmdsp/gps-acquisition">gps-acquisition</a> by David Ohm, MIT License,
          cut short and reduced to 8 bits or 1 bit. Orbits: International GNSS Service, by way of BKG.
          Coastlines: Natural Earth.
        </p>
      </footer>
    </div>
  </div>
  <ChipEdge />
</main>

<style>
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
