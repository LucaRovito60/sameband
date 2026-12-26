import type { Detector } from '../src/core/detectors';
import { at, type Matrix } from '../src/core/matrix';

/**
 * Individually optimal detector: for each user, picks the bit with the larger
 * posterior probability, summing over all the bits of the others. This, and not
 * the jointly optimal (ML) search, is what minimises the error rate of one user.
 * Test-only: far too slow for the page.
 */
export function individuallyOptimalDetector(
  r: Matrix,
  amplitudes: number[],
  sigma: number,
): Detector {
  const nUsers = r.rows;
  const candidates = Array.from({ length: 2 ** nUsers }, (_, c) => {
    const ab = amplitudes.map((a, k) => ((c >> k) & 1 ? a : -a));
    let energy = 0;
    for (let j = 0; j < nUsers; j++) {
      for (let k = 0; k < nUsers; k++) energy += ab[j] * ab[k] * at(r, j, k);
    }
    return { c, ab, energy };
  });
  return (y, decisions) => {
    const metrics = candidates.map(({ ab, energy }) =>
      ab.reduce((sum, x, k) => sum + 2 * x * y[k], -energy),
    );
    const top = Math.max(...metrics);
    const balance = new Float64Array(nUsers);
    metrics.forEach((metric, i) => {
      const weight = Math.exp((metric - top) / (2 * sigma ** 2));
      for (let k = 0; k < nUsers; k++) balance[k] += (candidates[i].c >> k) & 1 ? weight : -weight;
    });
    balance.forEach((b, k) => (decisions[k] = b >= 0 ? 1 : -1));
  };
}
