import type { Samples } from './acquisition';
import { samplesPerPeriod } from './acquisition';
import { CHIP_RATE_HZ, L1_HZ } from './cacode';
import { correlate, type Lock } from './tracking';

/** The navigation message: 50 bits per second under the code. IS-GPS-200, 20.3. */

export const PERIODS_PER_BIT = 20;
const PREAMBLE = [1, 0, 0, 0, 1, 0, 1, 1];
export const WORD = 30;

/** Data bits (1 to 24) that enter each of the six check bits, after the last two of the word before. */
const PARITY: readonly (readonly number[])[] = [
  [1, 2, 3, 5, 6, 10, 11, 12, 13, 14, 17, 18, 20, 23],
  [2, 3, 4, 6, 7, 11, 12, 13, 14, 15, 18, 19, 21, 24],
  [1, 3, 4, 5, 7, 8, 12, 13, 14, 15, 16, 19, 20, 22],
  [2, 4, 5, 6, 8, 9, 13, 14, 15, 16, 17, 20, 21, 23],
  [1, 3, 5, 6, 7, 9, 10, 14, 15, 16, 17, 18, 21, 22, 24],
  [3, 5, 6, 8, 9, 10, 11, 13, 15, 19, 22, 23, 24],
];

/** Correlation of every code period, with the phase of the carrier removed: +-A plus noise. */
export interface Prompt {
  re: Float64Array;
  im: Float64Array;
}

/** Follows one satellite through the recording, one code period at a time. */
export function follow(x: Samples, code: Int8Array, lock: Lock): Prompt {
  const n = samplesPerPeriod(x.sampleRateHz);
  const step = (CHIP_RATE_HZ * (1 + lock.dopplerHz / L1_HZ)) / x.sampleRateHz;
  const first = Math.round(lock.startChips / step);
  const periods = Math.floor((x.re.length - first) / n);
  const re = new Float64Array(periods);
  const im = new Float64Array(periods);
  // Second-order loop driven by decisions: a change of bit does not disturb it.
  let phase = 0;
  let drift = 0;
  let locked = false;
  for (let p = 0; p < periods; p++) {
    const [c] = correlate(x, code, lock, { first: first + p * n, length: n }, [0]);
    if (!locked) {
      phase = Math.atan2(c.im, c.re);
      locked = true;
    }
    re[p] = (c.re * Math.cos(phase) + c.im * Math.sin(phase)) / n;
    im[p] = (c.im * Math.cos(phase) - c.re * Math.sin(phase)) / n;
    const error = re[p] === 0 ? 0 : Math.atan(im[p] / re[p]);
    drift += 0.02 * error;
    phase += drift + 0.2 * error;
  }
  return { re, im };
}

export interface Bits {
  /** Code period where the first whole bit starts. */
  first: number;
  /** 0 or 1. All of them may be inverted: the phase alone cannot tell. */
  bits: number[];
}

/** Bits last 20 periods: the right start is the one where the sums are largest. */
export function toBits({ re }: Prompt): Bits {
  let result: Bits = { first: 0, bits: [] };
  let best = -1;
  for (let first = 0; first < PERIODS_PER_BIT; first++) {
    const count = Math.floor((re.length - first) / PERIODS_PER_BIT);
    const sums = Array.from({ length: count }, (_, b) => {
      let sum = 0;
      for (let k = 0; k < PERIODS_PER_BIT; k++) sum += re[first + b * PERIODS_PER_BIT + k];
      return sum;
    });
    const total = sums.reduce((s, v) => s + Math.abs(v), 0) / Math.max(count, 1);
    if (total > best) {
      best = total;
      result = { first, bits: sums.map((v) => (v < 0 ? 1 : 0)) };
    }
  }
  return result;
}

/** The 24 data bits of the word at `start`, or null if a check bit is wrong. Needs the two bits before. */
export function readWord(bits: readonly number[], start: number): number[] | null {
  if (start < 2 || start + WORD > bits.length) return null;
  const d29 = bits[start - 2];
  const d30 = bits[start - 1];
  const data = bits.slice(start, start + 24).map((b) => b ^ d30);
  const before = [d29, d30, d29, d30, d30, d29];
  const ok = PARITY.every(
    (places, i) => places.reduce((sum, p) => sum ^ data[p - 1], before[i]) === bits[start + 24 + i],
  );
  return ok ? data : null;
}

const toNumber = (bits: readonly number[]) => bits.reduce((n, b) => 2 * n + b, 0);

export interface Subframe {
  /** Index of its first bit. */
  start: number;
  inverted: boolean;
  /** 1 to 5. */
  number: number;
  /** Seconds of the GPS week when this subframe started. */
  timeOfWeekS: number;
  /** Week number modulo 1024: only subframe 1 carries it. */
  week: number | null;
}

/** Words checked in a row before a subframe is believed: 18 check bits. */
export const WORDS_CHECKED = 3;

export function findSubframe(bits: readonly number[]): Subframe | null {
  for (const inverted of [false, true]) {
    const b = inverted ? bits.map((v) => 1 - v) : bits;
    for (let start = 2; start + WORDS_CHECKED * WORD <= b.length; start++) {
      if (!PREAMBLE.every((v, i) => b[start + i] === v)) continue;
      const words = [0, 1, 2].map((w) => readWord(b, start + w * WORD));
      if (words.includes(null)) continue;
      const [, handover, third] = words as number[][];
      const number = toNumber(handover.slice(19, 22));
      if (number < 1 || number > 5) continue;
      return {
        start,
        inverted,
        number,
        // The count refers to the start of the next subframe, 6 seconds later.
        timeOfWeekS: toNumber(handover.slice(0, 17)) * 6 - 6,
        week: number === 1 ? toNumber(third.slice(0, 10)) : null,
      };
    }
  }
  return null;
}

/** GPS minus UTC, in seconds, since 2017. The satellites send it, but not in every subframe. */
export const LEAP_SECONDS = 18;
const GPS_EPOCH_MS = Date.UTC(1980, 0, 6);
const WEEK_MS = 604_800_000;

/** UTC, in the latest cycle of 1024 weeks that is not after `nowMs`. */
export function toUtc(week: number, timeOfWeekS: number, nowMs: number): Date {
  const weeksNow = Math.floor((nowMs - GPS_EPOCH_MS) / WEEK_MS);
  const cycle = Math.max(Math.floor((weeksNow - week) / 1024), 0);
  const weeks = week + 1024 * cycle;
  return new Date(GPS_EPOCH_MS + weeks * WEEK_MS + (timeOfWeekS - LEAP_SECONDS) * 1000);
}
