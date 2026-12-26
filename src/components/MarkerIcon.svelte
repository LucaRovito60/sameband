<script lang="ts">
  import type { Marker } from '../lib/detectors';
  import MarkerShape from './MarkerShape.svelte';

  let { marker, color }: { marker: Marker; color: string } = $props();
</script>

<svg width="20" height="20" viewBox="-12 -12 24 24" aria-hidden="true">
  <MarkerShape {marker} {color} />
</svg>

<style>
  svg {
    flex: none;
  }
</style>
