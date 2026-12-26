<script lang="ts">
  import { onMount, tick } from 'svelte';
  import Checker from './components/Checker.svelte';
  import Controls from './components/Controls.svelte';
  import Home from './components/Home.svelte';
  import Readout from './components/Readout.svelte';
  import Views from './components/Views.svelte';
  import { checkFromHash, type CheckInput } from './lib/checker';
  import { DETECTORS } from './lib/detectors';
  import { Lab } from './lib/lab.svelte';
  import { fromHash, homeFromHash, homeToHash, toHash, type HomeState } from './lib/url';
  import { SCENES, type Scene, type View } from './scenes/scenes';

  const ALL_VIEWS: View[] = ['errors', 'network', 'signals', 'constellations', 'correlation'];

  const lab = new Lab();
  let scene = $state.raw<Scene | null>(SCENES[0]);
  let home = $state.raw<HomeState | null>(homeFromHash(location.hash));
  /** The BER checker, when it is open: what its link asks for, and the link to what it shows now. */
  let check = $state.raw<Partial<CheckInput> | null>(checkFromHash(location.hash));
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
    if (home || check) {
      if (wasHome && check) opened = true;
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
      window.scrollTo(0, 0);
      heading?.focus({ preventScroll: true });
    };
    window.addEventListener('hashchange', onHashChange);
    return () => {
      window.removeEventListener('hashchange', onHashChange);
      lab.destroy();
    };
  });

  const hash = $derived(home ? homeToHash(home) : check ? checkHash : toHash(scene, lab.state));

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
      ? 'SameBand: CDMA you can see'
      : check
        ? 'Is your BER curve right? | SameBand'
        : `${scene ? scene.title : 'Free lab'} | SameBand`}</title
  >
</svelte:head>

<header>
  <div>
    <p class="brand"><a href="#home">SameBand</a></p>
    {#if !home && !check}
      <p>Several users, one band, the same moment. See how a receiver tells them apart.</p>
    {/if}
  </div>
  <nav aria-label="Scenes" class={{ home }}>
    <ol>
      {#each SCENES as s, i (s.id)}
        <li>
          <a
            href={toHash(s)}
            title={s.title}
            aria-current={!home && !check && s === scene ? 'page' : undefined}
          >
            <span class="visually-hidden">Scene </span>{i + 1}<span class="visually-hidden">
              : {s.title}
            </span>
          </a>
        </li>
      {/each}
    </ol>
    <a class="lab-link" href="#lab" aria-current={home || check || scene ? undefined : 'page'}>
      Free lab
    </a>
    <a class="lab-link" href="#check" aria-current={check ? 'page' : undefined}>
      Check a BER curve
    </a>
  </nav>
</header>

{#if home}
  <Home
    {home}
    opening={opening && !opened}
    {copied}
    onshare={copyLink}
    onchange={(next) => (home = next)}
  />
{:else if check}
  {#key check}
    <Checker initial={check} {copied} onshare={copyLink} onchange={(next) => (checkHash = next)} />
  {/key}
{:else}
  <main>
    <section class="panel side" aria-label={scene ? 'Scene' : 'Controls'}>
      <h1 tabindex="-1" bind:this={heading}>{scene ? scene.title : 'Free lab'}</h1>
      {#if scene}
        {#each scene.text as paragraph (paragraph)}
          <p>{paragraph}</p>
        {/each}
        <p class="task"><strong>Try it.</strong> {scene.task}</p>
        <Controls {lab} only={scene.controls} />
        <Readout {lab} />
        <div class="steps">
          {#if previous}<a class="button" href={toHash(previous)}>Back</a>{/if}
          {#if next}
            <a class="button primary" href={toHash(next)}>Next: {next.title}</a>
          {:else}
            <a class="button primary" href={toHash(null, lab.state)}>Continue in the free lab</a>
          {/if}
        </div>
      {:else}
        <Controls {lab} />
        <Readout {lab} />
      {/if}
      <button onclick={copyLink}>{copied ? 'Link copied' : 'Copy link to this setup'}</button>
    </section>

    <div class="views">
      <Views {lab} views={scene?.views ?? ALL_VIEWS} />
      <p class="soft">
        Assumptions: {lab.state.delayChips === undefined
          ? 'synchronous users'
          : 'delays of whole chips'}, BPSK, additive white Gaussian noise, and a receiver that knows
        codes, amplitudes and noise level exactly.
      </p>
    </div>
  </main>
{/if}

<style>
  header,
  main {
    max-width: 78rem;
    margin: 0 auto;
    padding: 0 1rem;
  }
  header {
    display: flex;
    flex-wrap: wrap;
    align-items: end;
    justify-content: space-between;
    gap: 0.75rem 2rem;
    padding-top: 1.5rem;
    padding-bottom: 1.1rem;
  }
  .brand {
    font-size: 1.75rem;
    font-weight: 750;
    line-height: 1.2;
    letter-spacing: -0.02em;
  }
  .brand a {
    text-decoration: none;
  }
  nav,
  ol {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.35rem;
  }
  ol {
    margin: 0;
    padding: 0;
    list-style: none;
  }
  nav a {
    display: grid;
    place-items: center;
    min-width: 2.6rem;
    height: 2.6rem;
    border: 1px solid var(--control);
    border-radius: 50%;
    text-decoration: none;
  }
  nav a:hover {
    border-color: var(--ink);
  }
  nav .lab-link {
    padding: 0 1rem;
    border-radius: 1.3rem;
  }
  nav a[aria-current] {
    background: var(--ink);
    border-color: var(--ink);
    color: var(--surface);
  }
  /* On a phone the opening page starts with the demo; its links are below it. */
  @media (max-width: 48rem) {
    nav.home {
      display: none;
    }
  }
  @media (max-width: 30rem) {
    nav,
    ol {
      gap: 0.25rem;
    }
    nav li a {
      min-width: 2.35rem;
      height: 2.35rem;
    }
    nav .lab-link {
      margin-top: 0.25rem;
    }
  }
  h1 {
    font-size: 1.625rem;
  }
  h1:focus {
    outline: none;
  }
  main {
    display: grid;
    gap: 1rem;
    padding-bottom: 3rem;
  }
  .side {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    align-content: start;
    padding: 1.1rem;
    background: var(--surface);
    border-radius: 8px;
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
  .button {
    display: inline-flex;
    align-items: center;
    min-height: 2.75rem;
    padding: 0.35rem 0.9rem;
    border: 1px solid var(--control);
    border-radius: 6px;
    text-decoration: none;
  }
  .button.primary {
    flex: 1;
    background: var(--ink);
    border-color: var(--ink);
    color: var(--surface);
  }
  .views {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    min-width: 0;
  }
  @media (min-width: 60rem) {
    main {
      grid-template-columns: 23rem minmax(0, 1fr);
      align-items: start;
    }
    .side {
      position: sticky;
      top: 1rem;
      max-height: calc(100vh - 2rem);
      overflow-y: auto;
      padding: 1.4rem;
    }
  }
</style>
