import { createDetector, ML_MAX_USERS, type DetectorKind } from '../core/detectors';
import { buildLink, STREAM, type LinkConfig } from '../core/link';
import { SingularMatrixError } from '../core/matrix';
import { BerSimulation } from '../core/montecarlo';
import { neuralDetector, type NeuralModel } from '../core/nn/trainer';
import { Rng } from '../core/rng';
import { sigmaFromEbN0Db } from '../core/theory';

/** The textbook detectors plus the neural one, which exists only once trained. */
export type SweepKind = DetectorKind | 'nn';

export interface SweepRequest {
  link: LinkConfig;
  detectors: SweepKind[];
  /** Needed to run 'nn'. */
  model?: NeuralModel;
  /** Eb/N0 values of user 1, in dB. */
  ebN0Db: number[];
  minErrors: number;
  minBits: number;
  maxBits: number;
}

export interface BerEstimate {
  detector: SweepKind;
  bits: number;
  /** Error count of each user over `bits` intervals. */
  errors: number[];
  done: boolean;
}

export interface SweepPoint {
  ebN0Db: number;
  estimates: BerEstimate[];
}

/** Why a detector cannot run on this link, or null if it can. */
export function unavailableReason(
  kind: SweepKind,
  link: ReturnType<typeof buildLink>,
): string | null {
  if (kind === 'ml' && link.r.rows > ML_MAX_USERS) {
    return `Exhaustive search needs 2^K tries: it stops at ${ML_MAX_USERS} users.`;
  }
  if (kind === 'decorrelator') {
    try {
      createDetector(kind, link.r, link.amplitudes, 1);
    } catch (error) {
      if (error instanceof SingularMatrixError) {
        return 'These codes are linearly dependent: R has no inverse.';
      }
      throw error;
    }
  }
  return null;
}

/** The noise stream depends on the Eb/N0 value only, not on its place in the sweep. */
export function noiseRng(seed: number, ebN0Db: number): Rng {
  return new Rng(seed, STREAM.noise + Math.round((ebN0Db + 100) * 100));
}

/**
 * Runs a sweep one block at a time. `onPoint` gets partial and final results;
 * `pause` is awaited regularly so that the worker can receive a cancel message.
 */
export async function runSweep(
  request: SweepRequest,
  onPoint: (point: SweepPoint) => void,
  isCancelled: () => boolean = () => false,
  pause: () => Promise<void> = () => Promise.resolve(),
): Promise<void> {
  const link = buildLink(request.link);
  const kinds = request.detectors.filter((kind) => unavailableReason(kind, link) === null);
  for (const ebN0Db of request.ebN0Db) {
    const sigma = sigmaFromEbN0Db(ebN0Db, link.amplitudes[0]);
    const simulation = new BerSimulation(
      link,
      sigma,
      kinds.map((kind) => {
        if (kind !== 'nn') return createDetector(kind, link.r, link.amplitudes, sigma);
        if (!request.model) throw new Error('The network is not trained');
        return neuralDetector(request.model);
      }),
      {
        minErrors: request.minErrors,
        minBits: request.minBits,
        maxBits: request.maxBits,
        watchedUser: 0,
      },
      noiseRng(request.link.seed, ebN0Db),
    );
    const report = () =>
      onPoint({
        ebN0Db,
        estimates: simulation.tallies.map((tally, i) => ({
          detector: kinds[i],
          bits: tally.bits,
          errors: [...tally.errors],
          done: tally.done,
        })),
      });
    let lastReport = performance.now();
    while (!simulation.done) {
      simulation.runBlock();
      const now = performance.now();
      if (now - lastReport > 100) {
        lastReport = now;
        report();
        await pause();
        if (isCancelled()) return;
      }
    }
    report();
  }
}
