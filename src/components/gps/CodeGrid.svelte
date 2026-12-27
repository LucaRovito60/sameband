<script lang="ts">
  import { PRNS, type Receiver } from '../../lib/receiver.svelte';

  interface Props {
    receiver: Receiver;
    /** Satellites already subtracted from the recording. */
    removed?: number[];
    pressed?: number | null;
    disabled?: boolean;
    /** Without it the squares are not buttons. */
    onpress?: (prn: number) => void;
  }
  let { receiver, removed = [], pressed = null, disabled = false, onpress }: Props = $props();

  const tiles = $derived(
    PRNS.map((prn) => {
      const level = receiver.peaks[prn]?.peakToMedianDb;
      const gone = removed.includes(prn);
      const found = !gone && receiver.found.includes(prn);
      let state = '';
      if (gone) state = ', removed';
      else if (found) state = `, found, ${level!.toFixed(1)} dB`;
      else if (level !== undefined) state = ', not found';
      const text = gone ? 'removed' : found ? level!.toFixed(1) : ' ';
      const kind = { found, gone, tried: level !== undefined };
      return { prn, text, kind, label: `Satellite ${prn}${state}` };
    }),
  );
</script>

<div
  class="grid"
  role={onpress ? 'group' : 'list'}
  aria-label={onpress ? 'The 32 codes. Press one to see its plot.' : 'The 32 codes'}
>
  {#each tiles as { prn, text, kind, label } (prn)}
    {#if onpress}
      <button
        class={['tile', kind]}
        aria-pressed={pressed === prn}
        aria-label={label}
        {disabled}
        onclick={() => onpress(prn)}
      >
        <b>{prn}</b><span>{text}</span>
      </button>
    {:else}
      <div class={['tile', kind]} role="listitem" aria-label={label}>
        <b>{prn}</b><span>{text}</span>
      </div>
    {/if}
  {/each}
</div>
<p class="note" aria-hidden="true">Levels in dB above the typical level</p>

<style>
  .grid {
    display: grid;
    grid-template-columns: repeat(8, minmax(0, 1fr));
    gap: 4px;
  }
  .tile {
    display: grid;
    align-content: center;
    min-height: 3.25rem;
    padding: 0.2rem 0;
    background: none;
    border: 1px solid var(--line);
    border-radius: 4px;
    color: var(--control);
    line-height: 1.25;
    text-align: center;
    transition: background 0.4s;
  }
  .tile:disabled {
    opacity: 1;
  }
  .tile.tried {
    color: var(--ink-soft);
  }
  .tile.found {
    background: var(--user1);
    border-color: var(--user1);
    color: var(--on-accent);
  }
  .tile.gone {
    border-style: dashed;
  }
  .tile.gone b {
    text-decoration: line-through;
  }
  .tile[aria-pressed='true'] {
    outline: 3px solid var(--ink);
    outline-offset: 1px;
  }
  span {
    overflow: hidden;
    font-size: 0.6875rem;
    white-space: nowrap;
  }
  .gone span {
    font-size: 0.625rem;
  }
  @media (min-width: 60rem) {
    .grid {
      grid-template-columns: repeat(16, minmax(0, 1fr));
    }
    span,
    .gone span {
      font-size: 0.8125rem;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    .tile {
      transition: none;
    }
  }
</style>
