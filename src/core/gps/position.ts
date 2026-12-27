import { fromRows, inverse } from '../matrix';
import { CHIP_RATE_HZ, L1_HZ } from './cacode';
import { geodetic, LIGHT_SPEED, pseudorange, type Orbit, type Vector } from './orbit';
import type { Lock } from './tracking';

/**
 * Where the antenna was, from milliseconds of signal. The delays are known only
 * up to a whole code period, 300 km of path, and the time only roughly. So the
 * Doppler shifts give a first position, then the delays give the final one with
 * the time as a fifth unknown: the coarse-time solution of assisted GPS.
 */

export interface Measure extends Lock {
  orbit: Orbit;
}

export interface Fix {
  position: Vector;
  /** Correction to the time given (s). */
  timeErrorS: number;
  /** What is left of every measurement (m), in the order given. */
  residuals: number[];
  /** First position, then one per iteration. */
  path: Vector[];
}

/** Below five satellites there is no solution; with five, nothing is left to judge it. */
export const MIN_SATELLITES = 5;
const PERIOD_M = LIGHT_SPEED * 1e-3;
const EARTH_RADIUS = 6_371_000;

/** Least squares by the normal equations, columns brought to a similar size first. */
function leastSquares(rows: number[][], y: number[]): number[] {
  const n = rows[0].length;
  const size = Array.from({ length: n }, (_, j) => Math.hypot(...rows.map((r) => r[j])));
  const a = rows.map((r) => r.map((v, j) => v / size[j]));
  const normal = Array.from({ length: n }, (_, j) =>
    Array.from({ length: n }, (_, k) => a.reduce((s, r) => s + r[j] * r[k], 0)),
  );
  const right = Array.from({ length: n }, (_, j) => a.reduce((s, r, i) => s + r[j] * y[i], 0));
  const inv = inverse(fromRows(normal)).data;
  return size.map((s, j) => right.reduce((t, v, k) => t + inv[j * n + k] * v, 0) / s);
}

const add = (p: Vector, d: number[]): Vector => [p[0] + d[0], p[1] + d[1], p[2] + d[2]];

function rate(orbit: Orbit, receiver: Vector, timeS: number): number {
  return (
    pseudorange(orbit, receiver, timeS + 0.5).metres -
    pseudorange(orbit, receiver, timeS - 0.5).metres
  );
}

/** From Doppler alone, assuming the antenna at sea level. Starts below the middle of the satellites. */
function dopplerFix(measures: readonly Measure[], timeS: number): Vector[] {
  const middle = [0, 0, 0];
  for (const m of measures) {
    pseudorange(m.orbit, [0, 0, 0], timeS).satellite.forEach((v, j) => (middle[j] += v));
  }
  const scale = EARTH_RADIUS / Math.hypot(...middle);
  let position: Vector = [middle[0] * scale, middle[1] * scale, middle[2] * scale];
  let drift = 0;
  const path = [position];
  const step = 100;
  for (let pass = 0; pass < 10; pass++) {
    const rows: number[][] = [];
    const left: number[] = [];
    for (const m of measures) {
      const here = rate(m.orbit, position, timeS);
      rows.push([
        ...[0, 1, 2].map((j) => {
          const moved = add(
            position,
            [0, 1, 2].map((k) => (k === j ? step : 0)),
          );
          return (rate(m.orbit, moved, timeS) - here) / step;
        }),
        1,
      ]);
      left.push((-m.dopplerHz * LIGHT_SPEED) / L1_HZ - here - drift);
    }
    const radius = Math.hypot(...position);
    rows.push([...position.map((v) => (v / radius) * 1e-3), 0]);
    left.push(-geodetic(position).height * 1e-3);
    const change = leastSquares(rows, left);
    position = add(position, change);
    drift += change[3];
    path.push(position);
    if (Math.hypot(change[0], change[1], change[2]) < 1) break;
  }
  return path;
}

/** Extra path in the lower atmosphere (m). The ionosphere is left out. */
function troposphere(receiver: Vector, satellite: Vector): number {
  const line = satellite.map((v, j) => v - receiver[j]);
  const along = line.reduce((s, v, j) => s + v * receiver[j], 0);
  return 2.4 / (along / (Math.hypot(...line) * Math.hypot(...receiver)) + 0.02);
}

/** `timeS`: seconds of the GPS week at the first sample, right to about half a minute. */
export function locate(measures: readonly Measure[], timeS: number): Fix {
  if (measures.length < MIN_SATELLITES) throw new RangeError('At least five satellites are needed');
  const path = dopplerFix(measures, timeS);
  let position = path[path.length - 1];
  let timeErrorS = 0;
  let bias: number | null = null;
  let residuals: number[] = [];
  for (let pass = 0; pass < 10; pass++) {
    const rows: number[][] = [];
    const left: number[] = [];
    for (const m of measures) {
      const t = timeS + timeErrorS;
      const { metres, satellite } = pseudorange(m.orbit, position, t);
      const measured = (m.startChips / CHIP_RATE_HZ) * LIGHT_SPEED;
      bias ??= measured - metres;
      const r = measured - metres - troposphere(position, satellite) - bias;
      left.push(r - PERIOD_M * Math.round(r / PERIOD_M));
      const away = satellite.map((v, j) => position[j] - v);
      const distance = Math.hypot(...away);
      rows.push([...away.map((v) => v / distance), 1, rate(m.orbit, position, t)]);
    }
    const change = leastSquares(rows, left);
    position = add(position, change);
    bias! += change[3];
    timeErrorS += change[4];
    path.push(position);
    residuals = left.map((r, i) => r - rows[i].reduce((s, v, j) => s + v * change[j], 0));
    if (Math.hypot(change[0], change[1], change[2]) < 1e-3) break;
  }
  return { position, timeErrorS, residuals, path };
}

export interface DopplerCheck {
  /** What every satellite shares: the error of the radio's own oscillator (Hz). */
  offsetHz: number;
  /** What the orbit alone would give (Hz), in the order given. */
  predictedHz: number[];
  /** Measured, minus predicted, minus the offset (Hz). */
  residualsHz: number[];
}

/**
 * The Doppler shifts measured, against those the orbits predict for an antenna
 * standing still at `position`. The delays put the antenna there; the Doppler
 * had no say in it, so this is a second, separate check.
 */
export function dopplerCheck(
  measures: readonly Measure[],
  position: Vector,
  timeS: number,
): DopplerCheck {
  const predictedHz = measures.map((m) => (-rate(m.orbit, position, timeS) * L1_HZ) / LIGHT_SPEED);
  const offsetHz =
    measures.reduce((sum, m, i) => sum + m.dopplerHz - predictedHz[i], 0) / measures.length;
  return {
    offsetHz,
    predictedHz,
    residualsHz: measures.map((m, i) => m.dopplerHz - predictedHz[i] - offsetHz),
  };
}

export function rms(values: readonly number[]): number {
  return Math.sqrt(values.reduce((s, v) => s + v * v, 0) / values.length);
}
