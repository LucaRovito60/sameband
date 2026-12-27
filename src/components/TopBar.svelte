<script lang="ts">
  import { toHash } from '../lib/url';
  import { SCENES, type Scene } from '../scenes/scenes';

  interface Props {
    place: 'home' | 'gps' | 'tour' | 'lab' | 'check';
    scene: Scene | null;
  }
  let { place, scene }: Props = $props();

  const PLACES = [
    { id: 'gps', name: 'Real GPS', href: '#gps' },
    { id: 'tour', name: 'Tour', href: toHash(SCENES[0]) },
    { id: 'lab', name: 'Lab', href: '#lab' },
    { id: 'check', name: 'BER checker', href: '#check' },
  ] as const;
</script>

<header class="band">
  <div class="wrap bar">
    <a class="brand" href="#home" aria-current={place === 'home' ? 'page' : undefined}>
      <svg width="34" height="24" viewBox="0 0 34 24" aria-hidden="true">
        <path d="M1 18V5h8v14h5V5h12v14h7" />
      </svg>
      SameBand
    </a>
    <nav aria-label="Site">
      {#each PLACES as p (p.id)}
        <a href={p.href} aria-current={place === p.id ? 'page' : undefined}>{p.name}</a>
      {/each}
    </nav>
  </div>
  {#if place === 'tour'}
    <nav class="wrap" aria-label="Steps of the tour">
      <ol>
        {#each SCENES as s, i (s.id)}
          <li>
            <a href={toHash(s)} title={s.title} aria-current={s === scene ? 'step' : undefined}>
              <span class="visually-hidden">Step </span>{i + 1}<span class="visually-hidden">
                : {s.title}
              </span>
            </a>
          </li>
        {/each}
      </ol>
    </nav>
  {/if}
</header>

<style>
  .bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: 0.4rem 2rem;
    padding-top: 1rem;
    padding-bottom: 0.75rem;
  }
  a {
    text-decoration: none;
  }
  .brand {
    display: inline-flex;
    align-items: center;
    gap: 0.6rem;
    min-height: 2.75rem;
    font-size: 1.5rem;
    font-weight: 750;
    letter-spacing: -0.02em;
  }
  .brand path {
    fill: none;
    stroke: var(--user1);
    stroke-width: 3;
  }
  .bar nav {
    display: flex;
    gap: 0.25rem;
  }
  .bar nav a {
    display: grid;
    place-items: center;
    min-height: 2.75rem;
    padding: 0 1rem;
    border-bottom: 3px solid transparent;
    color: var(--ink-soft);
  }
  .bar nav a:hover {
    color: var(--ink);
  }
  .bar nav a[aria-current] {
    color: var(--ink);
    font-weight: 650;
    border-bottom-color: var(--user1);
  }
  ol {
    display: grid;
    grid-template-columns: repeat(8, 1fr);
    gap: 2px;
    max-width: 34rem;
    margin: 0.5rem 0 0;
    padding: 0;
    list-style: none;
  }
  li a {
    display: grid;
    place-items: center;
    height: 2.5rem;
    background: var(--surface);
  }
  li a:hover {
    background: var(--line);
  }
  li a[aria-current] {
    background: var(--ink);
    color: var(--band);
    font-weight: 750;
  }
  @media (max-width: 40rem) {
    .bar nav {
      width: 100%;
      justify-content: space-between;
      gap: 0;
    }
    .bar nav a {
      padding: 0 0.35rem;
    }
  }
</style>
