<script lang="ts">
  interface Props {
    height: number;
    /** Text alternative: what the drawing shows. */
    label: string;
    /** Draws in CSS pixels. Everything reactive it reads triggers a redraw. */
    draw: (ctx: CanvasRenderingContext2D, width: number, height: number) => void;
  }
  let { height, label, draw }: Props = $props();

  let canvas: HTMLCanvasElement;
  let width = $state(0);

  $effect(() => {
    if (width === 0) return;
    const ratio = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * ratio);
    canvas.height = Math.round(height * ratio);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.font = '13px "Atkinson Hyperlegible Next", system-ui, sans-serif';
    draw(ctx, width, height);
  });
</script>

<div bind:clientWidth={width} role="img" aria-label={label}>
  <canvas bind:this={canvas} style:height="{height}px"></canvas>
</div>

<style>
  canvas {
    display: block;
    width: 100%;
  }
</style>
