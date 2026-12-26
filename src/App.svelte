<script lang="ts">
  import { onMount } from 'svelte';
  import BerChart from './components/BerChart.svelte';
  import BerTable from './components/BerTable.svelte';
  import Constellations from './components/Constellations.svelte';
  import Controls from './components/Controls.svelte';
  import Heatmap from './components/Heatmap.svelte';
  import NeuralPanel from './components/NeuralPanel.svelte';
  import Signals from './components/Signals.svelte';
  import { Lab } from './lib/lab.svelte';
  import { decodeState, encodeState } from './lib/state';

  const lab = new Lab();
  let copied = $state(false);

  const readUrl = () => new URLSearchParams(location.hash.slice(1));

  onMount(() => {
    const load = () => lab.update(decodeState(readUrl()));
    load();
    window.addEventListener('hashchange', load);
    return () => {
      window.removeEventListener('hashchange', load);
      lab.destroy();
    };
  });

  let urlTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const hash = encodeState(lab.state).toString();
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      history.replaceState(null, '', hash ? `#${hash}` : location.pathname + location.search);
    }, 200);
  });

  async function copyLink() {
    const hash = encodeState(lab.state).toString();
    await navigator.clipboard.writeText(location.origin + location.pathname + (hash && `#${hash}`));
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }
</script>

<header>
  <h1>SameBand</h1>
  <p>Several users, one band, the same moment. See how a receiver tells them apart.</p>
</header>

<main>
  <section class="panel side" aria-label="Controls">
    <Controls {lab} />
    <button onclick={copyLink}>{copied ? 'Link copied' : 'Copy link to this setup'}</button>
  </section>

  <div class="views">
    <section class="panel">
      <h2>How often is user 1 misread?</h2>
      <BerTable {lab} />
      <div class="status" role="status">
        {#if lab.status === 'running'}
          <span>Simulating: {lab.finishedPoints} of {lab.totalPoints} points</span>
          <button onclick={() => lab.stopSweep()}>Stop</button>
        {:else if lab.status === 'stopped'}
          <span>Stopped at {lab.finishedPoints} of {lab.totalPoints} points</span>
          <button onclick={() => lab.startSweep()}>Continue</button>
        {:else if lab.status === 'failed'}
          <span class="danger">The simulation stopped: {lab.error}</span>
          <button onclick={() => lab.startSweep()}>Try again</button>
        {:else if lab.status === 'done'}
          <span>All {lab.totalPoints} points simulated</span>
        {/if}
      </div>
      <BerChart {lab} />
    </section>

    <section class="panel">
      <h2>Can a neural network learn it?</h2>
      <NeuralPanel {lab} />
    </section>

    <section class="panel">
      <h2>What is on the band</h2>
      <p>
        Each user sends one bit as a pattern of chips. The antenna only gets the last trace. All
        traces share one vertical scale.
      </p>
      <Signals {lab} />
    </section>

    <section class="panel">
      <h2>What each detector sees</h2>
      <Constellations {lab} />
    </section>

    <section class="panel">
      <h2>How alike are the codes?</h2>
      <p>
        The matrix <span class="math">R</span>: 1 for a code with itself, 0 for codes that do not
        disturb each other. Blue is positive, red negative.
      </p>
      <Heatmap {lab} />
    </section>

    <p class="soft">
      Assumptions: synchronous users, BPSK, additive white Gaussian noise, and a receiver that knows
      codes, amplitudes and noise level exactly.
    </p>
  </div>
</main>

<style>
  header,
  main {
    max-width: 78rem;
    margin: 0 auto;
    padding: 0 1rem;
  }
  header {
    padding-top: 1.75rem;
    padding-bottom: 1.25rem;
  }
  h1 {
    font-size: 2.25rem;
    font-weight: 750;
    letter-spacing: -0.02em;
  }
  h2 {
    font-size: 1.375rem;
  }
  main {
    display: grid;
    gap: 1rem;
    padding-bottom: 3rem;
  }
  .panel {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.9rem;
    align-content: start;
    padding: 1.1rem;
    background: var(--surface);
    border-radius: 8px;
  }
  .views {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    min-width: 0;
  }
  .status {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem 1rem;
    min-height: 2.75rem;
  }
  .danger {
    color: var(--danger);
  }
  @media (min-width: 60rem) {
    main {
      grid-template-columns: 20rem minmax(0, 1fr);
      align-items: start;
    }
    .side {
      position: sticky;
      top: 1rem;
      max-height: calc(100vh - 2rem);
      overflow-y: auto;
    }
    .panel {
      padding: 1.4rem;
    }
  }
</style>
