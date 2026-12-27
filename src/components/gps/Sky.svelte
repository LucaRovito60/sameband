<script lang="ts" module>
  import type { Vector } from '../../core/gps/orbit';

  export interface SkySatellite {
    prn: number;
    position: Vector;
    left: boolean;
  }
</script>

<script lang="ts">
  import { readColors } from '../../lib/theme.svelte';
  import Canvas from '../Canvas.svelte';

  interface Props {
    /** Coastlines: longitude and latitude in turn, one list per ring. */
    land: number[][];
    satellites: SkySatellite[];
    /** Where the rays meet. */
    point: Vector;
    /** What the picture is centred on; it stays put while the point moves. */
    centre: Vector;
    height: number;
    label: string;
  }
  let { land, satellites, point, centre, height, label }: Props = $props();

  const EARTH = 6_371_000;
  /** How far above the horizontal the viewer stands. */
  const TILT = 0.62;

  const cross = (a: Vector, b: Vector): Vector => [
    a[1] * b[2] - a[2] * b[1],
    a[2] * b[0] - a[0] * b[2],
    a[0] * b[1] - a[1] * b[0],
  ];
  const unit = (a: Vector): Vector => {
    const size = Math.hypot(...a);
    return [a[0] / size, a[1] / size, a[2] / size];
  };
  const mix = (a: Vector, p: number, b: Vector, q: number): Vector => [
    a[0] * p + b[0] * q,
    a[1] * p + b[1] * q,
    a[2] * p + b[2] * q,
  ];
  const dot = (a: Vector, b: Vector) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

  function draw(ctx: CanvasRenderingContext2D, width: number, h: number) {
    const c = readColors(
      ['--surface', '--line', '--ink', '--user1', '--danger', '--control'],
      ctx.canvas,
    );
    // Seen from the south, with the antenna's vertical pointing up.
    const zenith = unit(centre);
    const right = unit(cross([0, 0, 1], zenith));
    const north = cross(zenith, right);
    const up = mix(zenith, Math.cos(TILT), north, Math.sin(TILT));
    const toViewer = mix(zenith, Math.sin(TILT), north, -Math.cos(TILT));

    const spots = satellites.map((s) => ({
      x: dot(s.position, right) / EARTH,
      y: dot(s.position, up) / EARTH,
    }));
    const left = Math.min(-1, ...spots.map((s) => s.x));
    const rightmost = Math.max(1, ...spots.map((s) => s.x));
    const top = Math.max(1, ...spots.map((s) => s.y));
    const bottom = Math.min(-1, ...spots.map((s) => s.y));
    const scale = Math.min((width - 44) / (rightmost - left), (h - 40) / (top - bottom));
    const x0 = width / 2 - ((left + rightmost) / 2) * scale;
    const y0 = 26 + top * scale;
    const place = (x: number, y: number) => [x0 + x * scale, y0 - y * scale] as const;

    ctx.beginPath();
    ctx.arc(x0, y0, scale, 0, 2 * Math.PI);
    ctx.fillStyle = c['--surface'];
    ctx.fill();
    ctx.save();
    ctx.clip();
    ctx.fillStyle = c['--control'];
    ctx.globalAlpha = 0.55;
    const rad = Math.PI / 180;
    for (const ring of land) {
      let seen = false;
      ctx.beginPath();
      for (let i = 0; i < ring.length; i += 2) {
        const lat = ring[i + 1] * rad;
        const lon = ring[i] * rad;
        const p: Vector = [
          Math.cos(lat) * Math.cos(lon),
          Math.cos(lat) * Math.sin(lon),
          Math.sin(lat),
        ];
        let x = dot(p, right);
        let y = dot(p, up);
        if (dot(p, toViewer) > 0) seen = true;
        else {
          // Behind the edge: follow the edge itself.
          const size = Math.hypot(x, y) || 1;
          x /= size;
          y /= size;
        }
        ctx.lineTo(...place(x, y));
      }
      if (seen) ctx.fill();
    }
    ctx.restore();

    const target = place(dot(point, right) / EARTH, dot(point, up) / EARTH);
    satellites.forEach((s, i) => {
      const [x, y] = place(spots[i].x, spots[i].y);
      ctx.strokeStyle = s.left ? c['--danger'] : c['--user1'];
      ctx.fillStyle = s.left ? c['--danger'] : c['--ink'];
      ctx.lineWidth = 1.5;
      ctx.setLineDash(s.left ? [3, 6] : []);
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(...target);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.beginPath();
      ctx.arc(x, y, 5, 0, 2 * Math.PI);
      ctx.fill();
      ctx.font = `700 14px ${getComputedStyle(ctx.canvas).fontFamily}`;
      const text = String(s.prn);
      // Outwards, away from the antenna, so that neighbours do not cover each other.
      const away = Math.hypot(x - target[0], y - target[1]) || 1;
      ctx.textAlign = 'center';
      ctx.fillText(text, x + ((x - target[0]) / away) * 17, y + ((y - target[1]) / away) * 17 + 5);
      ctx.textAlign = 'start';
    });
    ctx.fillStyle = c['--ink'];
    ctx.beginPath();
    ctx.arc(...target, 5, 0, 2 * Math.PI);
    ctx.fill();
  }
</script>

<Canvas {height} {draw} {label} />
