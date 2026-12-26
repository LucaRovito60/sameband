import { linearDetectorMatrix, type LinearKind } from '../core/detectors';
import { chipFilter, jammerSwing } from '../core/jammer';
import type { Link } from '../core/link';
import { SingularMatrixError } from '../core/matrix';
import { berDecorrelator, berLinear, sigmaFromEbN0Db } from '../core/theory';

export interface TheoryPoint {
  ebN0Db: number;
  /** Closed-form BER of user 1; a detector is missing when it does not exist for the link. */
  ber: Partial<Record<LinearKind, number>>;
}

export function theoryPoint(link: Link, ebN0Db: number): TheoryPoint {
  const { s, r, amplitudes, jammer } = link;
  const sigma = sigmaFromEbN0Db(ebN0Db, amplitudes[0]);
  const ber: TheoryPoint['ber'] = {};
  const linear = (kind: LinearKind) => {
    const m = linearDetectorMatrix(kind, r, amplitudes, sigma);
    const swing = jammer ? jammerSwing(jammer, chipFilter(s, m.data.subarray(0, m.cols))) : 0;
    return berLinear(m, r, amplitudes, sigma, 0, swing);
  };
  for (const kind of ['mf', 'mmse'] as const) {
    ber[kind] = linear(kind);
  }
  try {
    ber.decorrelator = jammer
      ? linear('decorrelator')
      : berDecorrelator(r, amplitudes[0], sigma, 0);
  } catch (error) {
    if (!(error instanceof SingularMatrixError)) throw error;
  }
  return { ebN0Db, ber };
}
