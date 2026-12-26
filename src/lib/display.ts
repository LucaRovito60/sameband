import { drawBits, matchedFilterBank, receive } from '../core/channel';
import { applyLinear, linearDetectorMatrix, sicDetector } from '../core/detectors';
import { STREAM, type Link } from '../core/link';
import { at, SingularMatrixError } from '../core/matrix';
import { Rng } from '../core/rng';

/** A few bit intervals, chip by chip, for the signal view. */
export interface SignalTrace {
  nChips: number;
  nIntervals: number;
  /** bits[m][k] */
  bits: number[][];
  /** users[k][t]: what user k alone puts on the band. */
  users: Float64Array[];
  sum: Float64Array;
  received: Float64Array;
}

export function traceSignals(
  link: Link,
  sigma: number,
  seed: number,
  nIntervals: number,
): SignalTrace {
  const { s, amplitudes } = link;
  const nChips = s.rows;
  const nUsers = s.cols;
  const rng = new Rng(seed, STREAM.display);
  const length = nChips * nIntervals;
  const trace: SignalTrace = {
    nChips,
    nIntervals,
    bits: [],
    users: Array.from({ length: nUsers }, () => new Float64Array(length)),
    sum: new Float64Array(length),
    received: new Float64Array(length),
  };
  for (let m = 0; m < nIntervals; m++) {
    const bits = drawBits(rng, new Int8Array(nUsers));
    trace.bits.push([...bits]);
    trace.received.set(receive(s, amplitudes, bits, sigma, rng), m * nChips);
    for (let i = 0; i < nChips; i++) {
      for (let k = 0; k < nUsers; k++) {
        const chip = at(s, i, k) * amplitudes[k] * bits[k];
        trace.users[k][m * nChips + i] = chip;
        trace.sum[m * nChips + i] += chip;
      }
    }
  }
  return trace;
}

export type SoftKind = 'mf' | 'decorrelator' | 'mmse' | 'sic';

export interface Constellation {
  kind: SoftKind;
  /** Output for user 1, scaled so that +-1 is the interference-free value. */
  x: Float64Array;
  /** The same for the strongest other user (all zeros with one user). */
  y: Float64Array;
  /** Transmitted bit of user 1. */
  bits: Int8Array;
  errors: number;
}

/** Index of the strongest user other than user 1, or null when user 1 is alone. */
export function strongestOther(amplitudes: readonly number[]): number | null {
  let best: number | null = null;
  for (let k = 1; k < amplitudes.length; k++) {
    if (best === null || amplitudes[k] > amplitudes[best]) best = k;
  }
  return best;
}

/** Soft outputs of the detectors that have one, all on the same received signal. */
export function constellations(
  link: Link,
  sigma: number,
  seed: number,
  nPoints: number,
): Constellation[] {
  const { s, r, amplitudes } = link;
  const nUsers = s.cols;
  const other = strongestOther(amplitudes);
  const rng = new Rng(seed, STREAM.constellation);
  const soft = new Float64Array(nUsers);
  const decisions = new Int8Array(nUsers);

  const outputs: { kind: SoftKind; run: (y: Float64Array) => void; gain: number[] }[] = [];
  for (const kind of ['mf', 'decorrelator', 'mmse'] as const) {
    try {
      const m = linearDetectorMatrix(kind, r, amplitudes, sigma);
      const gain = amplitudes.map((a, k) => {
        let g = 0;
        for (let j = 0; j < nUsers; j++) g += at(m, k, j) * at(r, j, k);
        return g * a;
      });
      outputs.push({ kind, run: (y) => applyLinear(m, y, soft), gain });
    } catch (error) {
      if (!(error instanceof SingularMatrixError)) throw error;
    }
  }
  const sic = sicDetector(r, amplitudes, soft);
  outputs.push({ kind: 'sic', run: (y) => sic(y, decisions), gain: amplitudes });

  const result = outputs.map(({ kind }) => ({
    kind,
    x: new Float64Array(nPoints),
    y: new Float64Array(nPoints),
    bits: new Int8Array(nPoints),
    errors: 0,
  }));
  const bits = new Int8Array(nUsers);
  for (let n = 0; n < nPoints; n++) {
    drawBits(rng, bits);
    const y = matchedFilterBank(s, receive(s, amplitudes, bits, sigma, rng));
    outputs.forEach(({ run, gain }, i) => {
      run(y);
      const c = result[i];
      c.x[n] = soft[0] / gain[0];
      c.y[n] = other === null ? 0 : soft[other] / gain[other];
      c.bits[n] = bits[0];
      if (soft[0] >= 0 !== bits[0] > 0) c.errors++;
    });
  }
  return result;
}
