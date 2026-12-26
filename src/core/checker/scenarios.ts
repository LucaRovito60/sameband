import { correlationMatrix } from '../codes';
import { linearDetectorMatrix, type LinearKind } from '../detectors';
import type { Matrix } from '../matrix';
import { berLinear, qFunction, sigmaFromEbN0Db } from '../theory';

export type Modulation = 'bpsk' | 'qpsk' | 'qam16';

export type Scenario =
  | { kind: Modulation }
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
  'es-n0' | 'noise-double' | 'noise-half' | 'symbol-errors' | 'per-chip' | 'gain-lost';

/** A known mistake, as the exact curve that a simulator with that mistake produces. */
export interface Cause {
  id: CauseId;
  /** How far it moves the curve in dB, positive when worse; null when it is not a shift. */
  shiftDb: number | null;
  curve: Curve;
}

const BITS_PER_SYMBOL: Record<Modulation, number> = { bpsk: 1, qpsk: 2, qam16: 4 };
const toDb = (ratio: number) => 10 * Math.log10(ratio);

function berAwgn(modulation: Modulation, ebN0Db: number): number {
  const ebN0 = 10 ** (ebN0Db / 10);
  if (modulation !== 'qam16') return qFunction(Math.sqrt(2 * ebN0));
  // Exact for Gray 16-QAM; a is half the distance between levels over sigma.
  const a = Math.sqrt(0.8 * ebN0);
  return (3 * qFunction(a) + 2 * qFunction(3 * a) - qFunction(5 * a)) / 4;
}

/** Symbol error rate: the two axes are independent, each with error probability q. */
function serAwgn(modulation: 'qpsk' | 'qam16', ebN0Db: number): number {
  const ebN0 = 10 ** (ebN0Db / 10);
  const q =
    modulation === 'qpsk' ? qFunction(Math.sqrt(2 * ebN0)) : 1.5 * qFunction(Math.sqrt(0.8 * ebN0));
  return q * (2 - q);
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
export function theoryCurve(scenario: Scenario): Curve {
  if (scenario.kind !== 'cdma') {
    const { kind } = scenario;
    return (ebN0Db) => berAwgn(kind, ebN0Db);
  }
  const { s, amplitudes, user, detector } = scenario;
  const r = correlationMatrix(s);
  // Only MMSE depends on the noise level.
  const fixed = detector === 'mmse' ? null : linearDetectorMatrix(detector, r, amplitudes, 0);
  return remember((ebN0Db) => {
    const sigma = sigmaFromEbN0Db(ebN0Db, amplitudes[user]);
    const m = fixed ?? linearDetectorMatrix(detector, r, amplitudes, sigma);
    return berLinear(m, r, amplitudes, sigma, user);
  });
}

/** The known mistakes that change something in this scenario. */
export function knownCauses(scenario: Scenario, theory: Curve): Cause[] {
  const shifted = (id: CauseId, shiftDb: number): Cause => ({
    id,
    shiftDb,
    curve: (ebN0Db) => theory(ebN0Db - shiftDb),
  });
  const causes: Cause[] = [];
  if (scenario.kind === 'qpsk' || scenario.kind === 'qam16') {
    const { kind } = scenario;
    causes.push(shifted('es-n0', toDb(BITS_PER_SYMBOL[kind])), {
      id: 'symbol-errors',
      shiftDb: null,
      curve: (ebN0Db) => serAwgn(kind, ebN0Db),
    });
  }
  causes.push(shifted('noise-double', toDb(2)), shifted('noise-half', -toDb(2)));
  if (scenario.kind === 'cdma' && scenario.s.rows > 1) {
    const gain = toDb(scenario.s.rows);
    causes.push(shifted('per-chip', -gain), shifted('gain-lost', gain));
  }
  return causes;
}
