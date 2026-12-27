<script lang="ts" module>
  /** Rows of heights drawn one in front of the other, the first at the back. */
  export interface Ridges {
    rows: number;
    columns: number;
    values: Float32Array;
    /** Height that fills the plot. */
    full: number;
    /** Points to name, and their rows to draw brighter. */
    peaks: { row: number; column: number; text: string; quiet?: boolean }[];
  }
</script>

<script lang="ts">
  import { readColors } from '../../lib/theme.svelte';
  import Canvas from '../Canvas.svelte';

  let { ridges, height, label }: { ridges: Ridges; height: number; label: string } = $props();

  function draw(ctx: CanvasRenderingContext2D, width: number, h: number) {
    const c = readColors(['--band', '--ink', '--user1', '--others'], ctx.canvas);
    const { rows, columns, values, full, peaks } = ridges;
    const labels: { x: number; y: number; text: string }[] = [];
    const top = h * 0.66;
    const reach = top - 22;
    for (let row = 0; row < rows; row++) {
      const depth = row / Math.max(rows - 1, 1);
      const base = top + depth * (h - 8 - top);
      const inset = (1 - depth) * width * 0.09;
      const step = (width - 2 * inset) / columns;
      const near = 0.75 + 0.25 * depth;
      const y = (value: number) => base - Math.min(value / full, 1.05) * reach * near;
      ctx.beginPath();
      ctx.moveTo(inset, base);
      for (let i = 0; i < columns; i++) {
        ctx.lineTo(inset + (i + 0.5) * step, y(values[row * columns + i]));
      }
      ctx.lineTo(width - inset, base);
      ctx.fillStyle = c['--band'];
      ctx.fill();
      const own = peaks.filter((p) => p.row === row);
      const chosen = own.some((p) => !p.quiet);
      for (const p of own) {
        labels.push({
          x: inset + (p.column + 0.5) * step,
          y: y(values[row * columns + p.column]) - 7,
          text: p.text,
        });
      }
      // Noise is grey; only a row that holds a satellite gets the signal colour.
      ctx.strokeStyle = chosen ? c['--user1'] : c['--others'];
      ctx.globalAlpha = chosen ? 1 : 0.3 + 0.55 * depth;
      ctx.lineWidth = chosen ? 2 : 1;
      ctx.lineJoin = 'round';
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    ctx.strokeStyle = c['--band'];
    ctx.lineWidth = 5;
    ctx.fillStyle = c['--ink'];
    ctx.font = `700 15px ${getComputedStyle(ctx.canvas).fontFamily}`;
    for (const { x, y, text } of labels) {
      const half = ctx.measureText(text).width / 2;
      const at = [Math.min(Math.max(x - half, 0), width - 2 * half), Math.max(y, 14)] as const;
      ctx.strokeText(text, ...at);
      ctx.fillText(text, ...at);
    }
  }
</script>

<Canvas {height} {draw} {label} />
