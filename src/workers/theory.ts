import { linearDetectorMatrix, type LinearKind } from '../core/detectors';
import type { Link } from '../core/link';
import { SingularMatrixError } from '../core/matrix';
import { berDecorrelator, berLinear, sigmaFromEbN0Db } from '../core/theory';

export interface TheoryPoint {
  ebN0Db: number;
  /** Closed-form BER of user 1; a detector is missing when it does not exist for the link. */
  ber: Partial<Record<LinearKind, number>>;
}

export function theoryPoint(link: Link, ebN0Db: number): TheoryPoint {
  const { r, amplitudes } = link;
  const sigma = sigmaFromEbN0Db(ebN0Db, amplitudes[0]);
  const ber: TheoryPoint['ber'] = {};
  for (const kind of ['mf', 'mmse'] as const) {
    ber[kind] = berLinear(
      linearDetectorMatrix(kind, r, amplitudes, sigma),
      r,
      amplitudes,
      sigma,
      0,
    );
  }
  try {
    ber.decorrelator = berDecorrelator(r, amplitudes[0], sigma, 0);
  } catch (error) {
    if (!(error instanceof SingularMatrixError)) throw error;
  }
  return { ebN0Db, ber };
}
