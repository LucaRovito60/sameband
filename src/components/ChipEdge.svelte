<script lang="ts">
  /** Lower edge of the band: one period of a length-31 m-sequence, repeated. */
  const CHIPS = '1111100110100100001010111011000';
  const WIDTH = 22;
</script>

<svg width="100%" height="14" aria-hidden="true">
  <defs>
    <pattern id="chips" width={CHIPS.length * WIDTH} height="14" patternUnits="userSpaceOnUse">
      {#each CHIPS as chip, i (i)}
        {#if chip === '1'}<rect x={i * WIDTH} width={WIDTH + 0.5} height="14" />{/if}
      {/each}
    </pattern>
  </defs>
  <rect width="100%" height="14" fill="url(#chips)" />
</svg>

<style>
  svg {
    display: block;
    margin-top: -1px;
    fill: var(--band);
    shape-rendering: crispEdges;
  }
</style>
