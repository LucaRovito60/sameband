<script lang="ts">
  import { onDestroy } from 'svelte';
  import { Receiver } from '../../lib/receiver.svelte';
  import ChipEdge from '../ChipEdge.svelte';
  import Search from './Search.svelte';

  let started = $state(false);
  const patch = new Receiver();
  onDestroy(() => patch.destroy());
</script>

<main>
  <div class="band">
    <div class="wrap open">
      <div class="intro">
        <h1 tabindex="-1">Find a satellite in the noise</h1>
        <p class={{ gone: started }}>
          This is a real radio recording. GPS satellites are in it, weaker than the noise, and your
          browser can dig them out.
        </p>
      </div>
      <Search receiver={patch} bind:started />
    </div>
  </div>
  <ChipEdge />
</main>

<style>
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
