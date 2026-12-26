import { drawBits, matchedFilterBank, receive } from './channel';
import type { Detector } from './detectors';
import { jammerSource } from './jammer';
import type { Link } from './link';
import type { Rng } from './rng';

/** Stopping is decided only at multiples of this many bit intervals, so results do not depend on timing. */
export const BLOCK_BITS = 2000;

export interface StopRule {
  /** Stop a detector once the watched user has at least this many errors... */
  minErrors: number;
  /** ...and has seen at least this many bit intervals... */
  minBits: number;
  /** ...or after this many bit intervals. */
  maxBits: number;
  watchedUser: number;
}

export interface Tally {
  bits: number;
  /** Error count of each user. */
  errors: number[];
  done: boolean;
}

/**
 * Chip-level Monte Carlo. All detectors see the same received signal; each one
 * stops on its own when it has enough errors.
 */
export class BerSimulation {
  readonly tallies: Tally[];
  private readonly bits: Int8Array;
  private readonly decisions: Int8Array;
  private readonly r: Float64Array;
  private readonly y: Float64Array;
  private readonly jam: ReturnType<typeof jammerSource> | null;

  constructor(
    private readonly link: Link,
    private readonly sigma: number,
    private readonly detectors: readonly Detector[],
    private readonly stop: StopRule,
    private readonly rng: Rng,
  ) {
    const nUsers = link.s.cols;
    this.tallies = detectors.map(() => ({ bits: 0, errors: Array(nUsers).fill(0), done: false }));
    this.bits = new Int8Array(nUsers);
    this.decisions = new Int8Array(nUsers);
    this.r = new Float64Array(link.s.rows);
    this.y = new Float64Array(nUsers);
    this.jam = link.jammer && jammerSource(link.jammer, link.s.rows);
  }

  get done(): boolean {
    return this.tallies.every((t) => t.done);
  }

  /** Simulates one block of bit intervals for the detectors still running. */
  runBlock(): void {
    const { link, sigma, detectors, tallies, bits, decisions, r, y, rng, jam } = this;
    const running = detectors.flatMap((detect, i) =>
      tallies[i].done ? [] : [{ detect, tally: tallies[i] }],
    );
    if (running.length === 0) return;
    const nBits = Math.min(BLOCK_BITS, this.stop.maxBits - running[0].tally.bits);
    for (let n = 0; n < nBits; n++) {
      drawBits(rng, bits);
      receive(link.s, link.amplitudes, bits, sigma, rng, r);
      jam?.(r, rng);
      matchedFilterBank(link.s, r, y);
      for (const { detect, tally } of running) {
        detect(y, decisions);
        for (let k = 0; k < bits.length; k++) if (decisions[k] !== bits[k]) tally.errors[k]++;
      }
    }
    for (const { tally } of running) {
      tally.bits += nBits;
      tally.done =
        tally.bits >= this.stop.maxBits ||
        (tally.bits >= this.stop.minBits &&
          tally.errors[this.stop.watchedUser] >= this.stop.minErrors);
    }
  }
}
