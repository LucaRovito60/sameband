import { describe, expect, it } from 'vitest';
import { createDetector, linearDetectorMatrix } from '../src/core/detectors';
import { buildLink, type LinkConfig } from '../src/core/link';
import { BerSimulation } from '../src/core/montecarlo';
import { Rng } from '../src/core/rng';
import { wilsonInterval, Z_9999 } from '../src/core/stats';
import { berLinear, berSingleUser, sigmaFromEbN0Db } from '../src/core/theory';
import { NEAR_FAR } from '../src/lib/presets';
import theoryGolden from './golden/theory.json';
import { runSweep, type SweepPoint, type SweepRequest } from '../src/workers/sweep';

const LINEAR = ['mf', 'decorrelator', 'mmse'] as const;

function simulate(
  config: LinkConfig,
  ebN0Db: number,
  kinds: string[],
  maxBits: number,
  seed: number,
) {
  const link = buildLink(config);
  const sigma = sigmaFromEbN0Db(ebN0Db);
  const detectors = kinds.map((k) => createDetector(k as 'mf', link.r, link.amplitudes, sigma));
  const stop = { minErrors: Infinity, minBits: 0, maxBits, watchedUser: 0 };
  const simulation = new BerSimulation(link, sigma, detectors, stop, new Rng(seed, 1));
  while (!simulation.done) simulation.runBlock();
  return { link, sigma, tallies: simulation.tallies };
}

describe('near-far test case (1 million bits per user)', () => {
  const started = performance.now();
  const { link, sigma, tallies } = simulate(NEAR_FAR, 7, [...LINEAR, 'sic', 'ml'], 1_000_000, 2026);
  const elapsed = performance.now() - started;

  it('has the same R as the Python reference, up to code signs', () => {
    const rho = [...link.r.data].map((x) => Math.abs(Math.round(x * 15)));
    expect(rho).toEqual([15, 1, 5, 1, 1, 15, 5, 1, 5, 5, 15, 3, 1, 1, 3, 15]);
    // The preset rounds the amplitudes 2 and 4 to 6 and 12 dB; the reference uses them exactly.
    const exact = [1, 2, 4, 10];
    const golden = theoryGolden.ber.find((g) => g.scenario === 'near-far' && g.ebN0Db === 7)!;
    for (const kind of LINEAR) {
      const m = linearDetectorMatrix(kind, link.r, exact, sigma);
      for (let k = 0; k < 4; k++) {
        const ratio = berLinear(m, link.r, exact, sigma, k) / golden[kind][k];
        expect(Math.abs(ratio - 1)).toBeLessThan(1e-9);
      }
    }
  });

  it('linear detectors: the 99.99% interval contains the theory for every user', () => {
    LINEAR.forEach((kind, i) => {
      const m = linearDetectorMatrix(kind, link.r, link.amplitudes, sigma);
      for (let k = 0; k < 4; k++) {
        const theory = berLinear(m, link.r, link.amplitudes, sigma, k);
        const { low, high } = wilsonInterval(tallies[i].errors[k], tallies[i].bits, Z_9999);
        expect(theory, `${kind}, user ${k + 1}`).toBeGreaterThanOrEqual(low);
        expect(theory, `${kind}, user ${k + 1}`).toBeLessThanOrEqual(high);
      }
    });
  });

  it('SIC and ML: weak user between the single-user bound and the decorrelator', () => {
    const bound = berSingleUser(1, sigma);
    const m = linearDetectorMatrix('decorrelator', link.r, link.amplitudes, sigma);
    const decorrelator = berLinear(m, link.r, link.amplitudes, sigma, 0);
    for (const i of [3, 4]) {
      const { low, high } = wilsonInterval(tallies[i].errors[0], tallies[i].bits, Z_9999);
      expect(high).toBeGreaterThanOrEqual(bound);
      expect(low).toBeLessThan(decorrelator);
      expect(tallies[i].errors[0] / tallies[i].bits).toBeLessThan(decorrelator);
    }
  });

  it('five detectors together take less than 3 s', () => {
    expect(elapsed).toBeLessThan(3000);
  });
});

it('theory holds on a crowded Gold link too', () => {
  const config: LinkConfig = {
    family: 'gold',
    nChips: 31,
    amplitudesDb: [0, 6, 3, 10, 0, -3, 6, 12],
    seed: 1,
  };
  const { link, sigma, tallies } = simulate(config, 5, [...LINEAR], 200_000, 5);
  LINEAR.forEach((kind, i) => {
    const m = linearDetectorMatrix(kind, link.r, link.amplitudes, sigma);
    for (let k = 0; k < 8; k++) {
      const theory = berLinear(m, link.r, link.amplitudes, sigma, k);
      const { low, high } = wilsonInterval(tallies[i].errors[k], tallies[i].bits, Z_9999);
      expect(theory).toBeGreaterThanOrEqual(low);
      expect(theory).toBeLessThanOrEqual(high);
    }
  });
});

describe('sweep', () => {
  const request: SweepRequest = {
    link: NEAR_FAR,
    detectors: ['mf', 'mmse', 'ml'],
    ebN0Db: [2, 6],
    minErrors: 100,
    minBits: 0,
    maxBits: 60_000,
  };
  const collect = async (r: SweepRequest) => {
    const last = new Map<number, SweepPoint>();
    await runSweep(r, (p) => last.set(p.ebN0Db, p));
    return [...last.values()];
  };

  it('is reproducible, and a point does not depend on the rest of the grid', async () => {
    const [first, second] = [await collect(request), await collect(request)];
    expect(second).toEqual(first);
    const [alone] = await collect({ ...request, ebN0Db: [6] });
    expect(alone).toEqual(first[1]);
  });

  it('stops each detector at 100 errors or at the bit cap', async () => {
    for (const point of await collect(request)) {
      for (const e of point.estimates) {
        expect(e.done).toBe(true);
        expect(e.errors[0] >= 100 || e.bits === 60_000).toBe(true);
      }
    }
  });

  it('can be cancelled', async () => {
    let points = 0;
    let cancelled = false;
    await runSweep(
      { ...request, ebN0Db: [20], maxBits: 1e9, minErrors: 1e9 },
      () => {
        points++;
        cancelled = true;
      },
      () => cancelled,
    );
    expect(points).toBe(1);
  });

  it('skips detectors that do not exist for the link', async () => {
    const crowded: LinkConfig = {
      family: 'random',
      nChips: 7,
      amplitudesDb: Array(11).fill(0),
      seed: 1,
    };
    const [point] = await collect({
      ...request,
      link: crowded,
      detectors: ['mf', 'decorrelator', 'ml'],
      ebN0Db: [2],
    });
    expect(point.estimates.map((e) => e.detector)).toEqual(['mf']);
  });
});
