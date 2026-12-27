<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Checker from './components/Checker.svelte';
  import ChipEdge from './components/ChipEdge.svelte';
  import Controls from './components/Controls.svelte';
  import Home from './components/Home.svelte';
  import Readout from './components/Readout.svelte';
  import TopBar from './components/TopBar.svelte';
  import Views from './components/Views.svelte';
  import { checkFromHash, type CheckInput } from './lib/checker';
  import { DETECTORS } from './lib/detectors';
  import { Lab } from './lib/lab.svelte';
  import {
    fromHash,
    homeFromHash,
    homeToHash,
    gpsFromHash,
    toHash,
    type HomeState,
  } from './lib/url';
  import { SCENES, type Scene, type View } from './scenes/scenes';

  const ALL_VIEWS: View[] = ['errors', 'network', 'signals', 'constellations', 'correlation'];

  const lab = new Lab();
  let scene = $state.raw<Scene | null>(SCENES[0]);
  let home = $state.raw<HomeState | null>(homeFromHash(location.hash));
  /** The BER checker, when it is open: what its link asks for, and the link to what it shows now. */
  let check = $state.raw<Partial<CheckInput> | null>(checkFromHash(location.hash));
  /** The scene of the GPS page to open, or '' for its beginning. */
  let gps = $state(gpsFromHash(location.hash));
  let gpsHash = $state(location.hash);
  let checkHash = $state('#check');
  /** The opening plays only for a plain visit, not for a shared setup. */
  const opening = homeFromHash(location.hash) !== null && !location.hash.includes('&');
  let opened = $state(false);
  let copied = $state(false);
  let heading: HTMLHeadingElement | undefined = $state();

  const index = $derived(scene ? SCENES.indexOf(scene) : -1);
  const previous = $derived(index > 0 ? SCENES[index - 1] : null);
  const next = $derived(index >= 0 ? (SCENES[index + 1] ?? null) : null);

  function load() {
    const wasHome = home !== null;
    home = homeFromHash(location.hash);
    check = checkFromHash(location.hash);
    gps = gpsFromHash(location.hash);
    gpsHash = location.hash;
    if (home || check || gps !== null) {
      if (wasHome && !home) opened = true;
      lab.stopSweep();
      return;
    }
    if (wasHome) opened = true;
    const target = fromHash(location.hash);
    scene = target.scene;
    lab.offered = target.scene
      ? DETECTORS.filter((d) => target.scene!.detectors.includes(d.kind))
      : DETECTORS;
    lab.hidden = new Set();
    lab.open(target.state);
  }

  onMount(() => {
    load();
    const onHashChange = async () => {
      load();
      await tick();
      if (!gps) window.scrollTo(0, 0);
      heading?.focus({ preventScroll: true });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      lab.destroy();
    };
  });

  const hash = $derived(
    home ? homeToHash(home) : gps !== null ? gpsHash : check ? checkHash : toHash(scene, lab.state),
  );

  let urlTimer: ReturnType<typeof setTimeout> | undefined;
  $effect(() => {
    const target = hash;
    clearTimeout(urlTimer);
    urlTimer = setTimeout(() => {
      if (location.hash !== target) history.replaceState(null, '', target);
    }, 200);
  });

  async function copyLink() {
    await navigator.clipboard.writeText(location.origin + location.pathname + hash);
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }
</script>

<svelte:head>
  <title
    >{home
      ? 'SameBand: dig a GPS satellite out of the noise'
      : gps !== null
        ? 'Find a satellite in the noise | SameBand'
        : check
          ? 'Is your BER curve right? | SameBand'
          : `${scene ? scene.title : 'Free lab'} | SameBand`}</title
  >
</svelte:head>

<TopBar
  place={home ? 'home' : gps !== null ? 'gps' : check ? 'check' : scene ? 'tour' : 'lab'}
  {scene}
/>

{#if home}
  <Home
    {home}
    opening={opening && !opened}
    {copied}
    onshare={copyLink}
    onchange={(next) => (home = next)}
  />
{:else if gps !== null}
  {#await import('./components/gps/Gps.svelte') then { default: Gps }}
    {#key gps}<Gps scene={gps} />{/key}
  {/await}
{:else if check}
  {#key check}
    <Checker initial={check} {copied} onshare={copyLink} onchange={(next) => (checkHash = next)} />
  {/key}
{:else}
  <main>
    <div class="band">
      <div class="wrap title">
        <h1 tabindex="-1" bind:this={heading}>{scene ? scene.title : 'Free lab'}</h1>
        {#if !scene}
          <p>Every control at once. Add users, change codes and powers, train the network.</p>
        {/if}
      </div>
    </div>
    <ChipEdge />
    <div class="wrap columns">
      <section class="side" aria-label={scene ? 'Explanation and controls' : 'Controls'}>
        {#if scene}
          {#each scene.text as paragraph (paragraph)}
            <p>{paragraph}</p>
          {/each}
        {/if}
        <div class="panel">
          {#if scene}
            <p class="task"><strong>Try it.</strong> {scene.task}</p>
            <Controls {lab} only={scene.controls} />
          {:else}
            <Controls {lab} />
          {/if}
          <Readout {lab} />
        </div>
        {#if scene}
          <div class="steps">
            {#if previous}<a class="button" href={toHash(previous)}>Back</a>{/if}
            {#if next}
              <a class="button primary" href={toHash(next)}>Next: {next.title}</a>
            {:else}
              <a class="button primary" href={toHash(null, lab.state)}>Continue in the free lab</a>
            {/if}
          </div>
        {/if}
        <button onclick={copyLink}>{copied ? 'Link copied' : 'Copy link to this setup'}</button>
      </section>

      <div class="views">
        <Views {lab} views={scene?.views ?? ALL_VIEWS} />
        <p class="soft">
          Assumptions: {lab.state.delayChips === undefined
            ? 'synchronous users'
            : 'delays of whole chips'}, BPSK, additive white Gaussian noise, and a receiver that
          knows codes, amplitudes and noise level exactly.
        </p>
      </div>
    </div>
  </main>
{/if}

<footer class="wrap">
  <a href="https://github.com/LucaRovito60/sameband">Source code on GitHub</a>
  <a href="https://github.com/LucaRovito60/sameband/blob/main/docs/THEORY.md">Theory</a>
  <a href="https://github.com/LucaRovito60/sameband/blob/main/docs/REFERENCES.md">References</a>
</footer>

<style>
  footer {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem 1.75rem;
    padding-top: 1.5rem;
    padding-bottom: 2rem;
  }
  footer a {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
  }
  .title {
    display: grid;
    gap: 0.5rem;
    padding-top: 1.1rem;
    padding-bottom: 1.4rem;
  }
  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    padding-top: 1.25rem;
    padding-bottom: 3rem;
  }
  .side {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    align-content: start;
  }
  .task {
    padding-left: 0.9rem;
    border-left: 3px solid var(--user1);
  }
  .steps {
    display: flex;
    flex-wrap: wrap;
    gap: 0.6rem;
  }
  .steps .primary {
    flex: 1;
  }
  .views {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    min-width: 0;
  }
  @media (min-width: 60rem) {
    .columns {
      grid-template-columns: 24rem minmax(0, 1fr);
      align-items: start;
      gap: 2rem;
      padding-top: 1.75rem;
    }
    .side {
      position: sticky;
      top: 0;
      max-height: 100vh;
      overflow-y: auto;
      margin: -0.75rem;
      padding: 0.75rem;
    }
  }
</style>
