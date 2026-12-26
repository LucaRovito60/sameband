<script lang="ts" module>
  import type { Marker } from '../lib/detectors';

  /**
   * Markers centred on the origin. Detectors often agree, so the shapes nest:
   * the triangle and the circle are open rings around the solid ones.
   */
  const SHAPES: Record<Marker, { d: string; open?: boolean }> = {
    square: { d: 'M-4-4H4V4H-4Z' },
    triangle: { d: 'M0-8.5L7.5 5H-7.5Z', open: true },
    diamond: { d: 'M0-4.5L4.5 0L0 4.5L-4.5 0Z' },
    circle: { d: 'M-7 0A7 7 0 1 0 7 0A7 7 0 1 0-7 0Z', open: true },
    cross: {
      d: 'M-4.5-2.5L-2.5-4.5L0-2L2.5-4.5L4.5-2.5L2 0L4.5 2.5L2.5 4.5L0 2L-2.5 4.5L-4.5 2.5L-2 0Z',
    },
    star: {
      d: 'M0-11L2.6-3.6L10.5-3.4L4.2 1.4L6.5 9L0 4.4L-6.5 9L-4.2 1.4L-10.5-3.4L-2.6-3.6Z',
      open: true,
    },
  };
</script>

<script lang="ts">
  let { marker, color }: { marker: Marker; color: string } = $props();
  const shape = $derived(SHAPES[marker]);
</script>

<path
  d={shape.d}
  fill={shape.open ? 'none' : `var(${color})`}
  stroke={shape.open ? `var(${color})` : 'none'}
  stroke-width="2"
/>
