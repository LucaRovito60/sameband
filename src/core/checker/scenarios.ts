import { correlationMatrix } from '../codes';
import { linearDetectorMatrix, type LinearKind } from '../detectors';
import type { Matrix } from '../matrix';
import { berLinear, qFunction, sigmaFromEbN0Db } from '../theory';

export type Modulation = 'bpsk' | 'qpsk' | 'qam16';

export type Scenario =
  | {
      kind: Modulation;
      /** Rayleigh: every symbol has its own random gain, which the receiver knows. */
      channel?: 'awgn' | 'rayleigh';
    }
  | {
      kind: 'cdma';
      /** N x K, one unit-norm code per column. */
      s: Matrix;
      amplitudes: number[];
      /** The user whose errors were counted, from 0. */
      user: number;
      detector: LinearKind;
    };

/** Error rate against the Eb/N0 written in the data, in dB. */
export type Curve = (ebN0Db: number) => number;

export type CauseId =
  | 'es-n0'
  | 'noise-double'
  | 'noise-half'
  | 'symbol-errors'
  | 'natural-mapping'
  | 'no-fading'
  | 'per-chip'
  | 'gain-lost';

/** An error rate, and how much its count varies. */
export interface Law {
  curve: Curve;
  /**
   * Variance of the error count over the binomial one, where errors come in
   * groups. Absent when the binomial is exact or cautious.
   */
  spread?: Curve;
}

/** A known mistake, as the exact curve that a simulator with that mistake produces. */
export interface Cause extends Law {
  id: CauseId;
  /** How far it moves the curve in dB, positive when worse; null when it is not a shift. */
  shiftDb: number | null;
}

export const BITS_PER_SYMBOL: Record<Modulation, number> = { bpsk: 1, qpsk: 2, qam16: 4 };
const toDb = (ratio: number) => 10 * Math.log10(ratio);

/** Mean and mean square of the wrong bits in one symbol, at a given Eb/N0 (linear). */
interface Moments {
  mean: number;
  square: number;
}

/** Two axes with independent noise, each with the moments given. */
const twoAxes = ({ mean, square }: Moments): Moments => ({
  mean: 2 * mean,
  square: 2 * square + 2 * mean * mean,
});

/** `a` is half the distance between 16-QAM levels over sigma. */
const levels = (ebN0: number) => {
  const a = Math.sqrt(0.8 * ebN0);
  return [qFunction(a), qFunction(3 * a), qFunction(5 * a)];
};

function gray(modulation: Modulation, ebN0: number): Moments {
  if (modulation === 'qam16') {
    const [q1, q3, q5] = levels(ebN0);
    return twoAxes({ mean: (3 * q1 + 2 * q3 - q5) / 2, square: (3 * q1 + 6 * q3 - 3 * q5) / 2 });
  }
  const q = qFunction(Math.sqrt(2 * ebN0));
  return modulation === 'bpsk' ? { mean: q, square: q } : twoAxes({ mean: q, square: q });
}

/**
 * Points numbered in natural binary order: around the circle for QPSK, along
 * each axis for 16-QAM. Crossing from 01 to 10 costs two bits.
 */
function natural(modulation: 'qpsk' | 'qam16', ebN0: number): Moments {
  if (modulation === 'qpsk') {
    const q = qFunction(Math.sqrt(2 * ebN0));
    return { mean: q * (3 - 2 * q), square: q * (5 - 4 * q) };
  }
  const [q1, q3, q5] = levels(ebN0);
  return twoAxes({ mean: (4 * q1 - q3 + q5) / 2, square: (6 * q1 - 3 * q3 + 3 * q5) / 2 });
}

/** Symbol error rate: the two axes are independent, each with error probability q. */
function symbolErrorRate(modulation: 'qpsk' | 'qam16', ebN0: number): number {
  const q =
    modulation === 'qpsk' ? qFunction(Math.sqrt(2 * ebN0)) : 1.5 * qFunction(Math.sqrt(0.8 * ebN0));
  return q * (2 - q);
}

/** Q(√(cγ)) averaged over Rayleigh fading, where γ is exponential with the mean given. */
function fadedQ(c: number, meanEbN0: number): number {
  const x = c * meanEbN0;
  // ½(1 − √(x/(2+x))), written so that nothing cancels when x is large.
  return 1 / ((2 + x) * (1 + Math.sqrt(x / (2 + x))));
}

function fadedBer(modulation: Modulation, meanEbN0: number): number {
  if (modulation !== 'qam16') return fadedQ(2, meanEbN0);
  const [q1, q3, q5] = [0.8, 7.2, 20].map((c) => fadedQ(c, meanEbN0));
  return (3 * q1 + 2 * q3 - q5) / 4;
}

/** Nodes and weights of the Gauss-Legendre rule on [0, 1], by Newton's method. */
function gaussLegendre(n: number): { x: number; weight: number }[] {
  return Array.from({ length: n }, (_, i) => {
    let z = Math.cos((Math.PI * (i + 0.75)) / (n + 0.5));
    let slope = 1;
    for (let step = 0; step < 10; step++) {
      let before = 1;
      let value = z;
      for (let j = 2; j <= n; j++) {
        [before, value] = [value, ((2 * j - 1) * z * value - (j - 1) * before) / j];
      }
      slope = (n * (z * value - before)) / (z * z - 1);
      z -= value / slope;
    }
    return { x: (1 + z) / 2, weight: 1 / ((1 - z * z) * slope * slope) };
  });
}

const RULE = gaussLegendre(64);

/**
 * Average over Rayleigh fading, for the quantities without a short closed form.
 * The integral is in the amplitude t = √γ, up to where either factor is negligible:
 * the density beyond 6.5 times its scale, the error rates beyond t = 10.
 */
function averageOverFading(f: (ebN0: number) => number, meanEbN0: number): number {
  const top = Math.min(10, 6.5 * Math.sqrt(meanEbN0));
  let sum = 0;
  for (const { x, weight } of RULE) {
    const g = (x * top) ** 2;
    sum += weight * x * Math.exp(-g / meanEbN0) * f(g);
  }
  return (2 * top * top * sum) / meanEbN0;
}

const linear = (ebN0Db: number) => 10 ** (ebN0Db / 10);

/** Variance of the errors in a symbol of k bits, over the one of k independent bits. */
function excess({ mean, square }: Moments, k: number): number {
  return (square - mean * mean) / (mean * (1 - mean / k));
}

/** Averages both moments over fading when there is any. */
function spreadOf(at: (ebN0: number) => Moments, k: number, faded: boolean): Curve {
  return remember((ebN0Db) => {
    const ebN0 = linear(ebN0Db);
    if (!faded) return excess(at(ebN0), k);
    return excess(
      {
        mean: averageOverFading((g) => at(g).mean, ebN0),
        square: averageOverFading((g) => at(g).square, ebN0),
      },
      k,
    );
  });
}

/** Remembers values: the same Eb/N0 comes back many times while an offset is searched. */
function remember(curve: Curve): Curve {
  const known = new Map<number, number>();
  return (ebN0Db) => {
    let value = known.get(ebN0Db);
    if (value === undefined) {
      value = curve(ebN0Db);
      known.set(ebN0Db, value);
    }
    return value;
  };
}

/** The exact error rate for a scenario. Throws SingularMatrixError if the decorrelator does not exist. */
export function theoryLaw(scenario: Scenario): Law {
  if (scenario.kind !== 'cdma') {
    const { kind } = scenario;
    const k = BITS_PER_SYMBOL[kind];
    if (scenario.channel !== 'rayleigh') {
      return { curve: (ebN0Db) => gray(kind, linear(ebN0Db)).mean / k };
    }
    return {
      curve: (ebN0Db) => fadedBer(kind, linear(ebN0Db)),
      // The bits of a symbol share its gain: in a deep fade they fail together.
      spread: k > 1 ? spreadOf((g) => gray(kind, g), k, true) : undefined,
    };
  }
  const { s, amplitudes, user, detector } = scenario;
  const r = correlationMatrix(s);
  // Only MMSE depends on the noise level.
  const fixed = detector === 'mmse' ? null : linearDetectorMatrix(detector, r, amplitudes, 0);
  return {
    curve: remember((ebN0Db) => {
      const sigma = sigmaFromEbN0Db(ebN0Db, amplitudes[user]);
      const m = fixed ?? linearDetectorMatrix(detector, r, amplitudes, sigma);
      return berLinear(m, r, amplitudes, sigma, user);
    }),
  };
}

/** A law moved to the right by some dB. */
export function shiftLaw({ curve, spread }: Law, shiftDb: number): Law {
  return {
    curve: (ebN0Db) => curve(ebN0Db - shiftDb),
    spread: spread && ((ebN0Db) => spread(ebN0Db - shiftDb)),
  };
}

/** The known mistakes that change something in this scenario. */
export function knownCauses(scenario: Scenario, theory: Law): Cause[] {
  const shifted = (id: CauseId, shiftDb: number): Cause => ({
    id,
    shiftDb,
    ...shiftLaw(theory, shiftDb),
  });
  const causes: Cause[] = [];
  const faded = scenario.kind !== 'cdma' && scenario.channel === 'rayleigh';
  if (scenario.kind === 'qpsk' || scenario.kind === 'qam16') {
    const { kind } = scenario;
    const k = BITS_PER_SYMBOL[kind];
    const average = (f: (ebN0: number) => number): Curve =>
      faded
        ? remember((ebN0Db) => averageOverFading(f, linear(ebN0Db)))
        : (ebN0Db) => f(linear(ebN0Db));
    causes.push(
      shifted('es-n0', toDb(k)),
      { id: 'symbol-errors', shiftDb: null, curve: average((g) => symbolErrorRate(kind, g)) },
      {
        id: 'natural-mapping',
        shiftDb: null,
        curve: average((g) => natural(kind, g).mean / k),
        spread: spreadOf((g) => natural(kind, g), k, faded),
      },
    );
  }
  causes.push(shifted('noise-double', toDb(2)), shifted('noise-half', -toDb(2)));
  if (faded) {
    causes.push({ id: 'no-fading', shiftDb: null, ...theoryLaw({ kind: scenario.kind }) });
  }
  if (scenario.kind === 'cdma' && scenario.s.rows > 1) {
    const gain = toDb(scenario.s.rows);
    causes.push(shifted('per-chip', -gain), shifted('gain-lost', gain));
  }
  return causes;
}
