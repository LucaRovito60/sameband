<script lang="ts">
  import type { Lab } from '../lib/lab.svelte';
  import type { View } from '../scenes/scenes';
  import BerChart from './BerChart.svelte';
  import BerTable from './BerTable.svelte';
  import Constellations from './Constellations.svelte';
  import Delays from './Delays.svelte';
  import Heatmap from './Heatmap.svelte';
  import Jammer from './Jammer.svelte';
  import NeuralPanel from './NeuralPanel.svelte';
  import Signals from './Signals.svelte';
  import Spectrum from './Spectrum.svelte';

  let { lab, views }: { lab: Lab; views: readonly View[] } = $props();
  const alone = $derived(lab.state.amplitudesDb.length === 1);
</script>

{#each views as view (view)}
  <section>
    {#if view === 'errors'}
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
    {:else if view === 'network'}
      <h2>Can a neural network learn it?</h2>
      <NeuralPanel {lab} />
    {:else if view === 'signals'}
      <h2>What is on the band</h2>
      <p>
        {#if alone}
          Two bits of user 1, chip by chip. The antenna gets the last trace, with the noise.
        {:else}
          Each user sends one bit as a pattern of chips. The antenna gets only the last trace. All
          traces share one vertical scale.
        {/if}
      </p>
      <Signals {lab} />
    {:else if view === 'spectrum'}
      <h2>The same energy on a wider band</h2>
      <Spectrum {lab} />
    {:else if view === 'jammer'}
      <h2>What despreading does</h2>
      <Jammer {lab} />
    {:else if view === 'delays'}
      <h2>One code sliding over the other</h2>
      <Delays {lab} />
    {:else if view === 'constellations'}
      <h2>What the detector decides on</h2>
      <Constellations {lab} />
    {:else}
      <h2>How alike are the codes?</h2>
      <p>
        The matrix <span class="math">R</span>: 1 for a code with itself, 0 for codes that do not
        disturb each other. Blue is positive, red negative.
      </p>
      <Heatmap {lab} />
    {/if}
  </section>
{/each}

<style>
  section {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 0.9rem;
    align-content: start;
    padding: 1.1rem;
    background: var(--surface);
    border-radius: 8px;
  }
  h2 {
    font-size: 1.375rem;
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
    section {
      padding: 1.4rem;
    }
  }
</style>
