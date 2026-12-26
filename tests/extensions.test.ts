import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { goldCodes, randomCodes, walshCodes } from '../src/core/codes';
import { delayCodes, worstLeak } from '../src/core/delays';
import { createDetector } from '../src/core/detectors';
import {
  jammerSource,
  jammerSwing,
  processingGainDb,
  toneResponse,
  type Jammer,
} from '../src/core/jammer';
import { buildLink, type LinkConfig } from '../src/core/link';
import { at, identity, zeros } from '../src/core/matrix';
import { BerSimulation } from '../src/core/montecarlo';
import { Rng } from '../src/core/rng';
import { wilsonInterval, Z_9999 } from '../src/core/stats';
import { berLinear, sigmaFromEbN0Db } from '../src/core/theory';
import { correlationMatrix } from '../src/core/codes';
import { theoryPoint } from '../src/workers/theory';

interface Case {
  ebN0Db: number;
  ber: number;
}
interface Golden {
  delayed: (Case & { chips: number[][]; amplitudes: number[]; delays: number[] })[];
  jammed: (Case & { chips: number[]; jammerDb: number; frequency: number })[];
}
const golden: Golden = JSON.parse(
  readFileSync(new URL('./golden/extensions.json', import.meta.url), 'utf8'),
);

const column = (chips: number[]) => {
  const s = zeros(chips.length, 1);
  chips.forEach((c, i) => (s.data[i] = c / Math.sqrt(chips.length)));
  return s;
};
const relative = (a: number, b: number) => Math.abs(a / b - 1);

describe('against the Python reference', () => {
  it('matched filter with delayed users', () => {
    for (const c of golden.delayed) {
      const s = zeros(c.chips.length, c.amplitudes.length);
      c.chips.flat().forEach((chip, i) => (s.data[i] = chip / Math.sqrt(c.chips.length)));
      const late = delayCodes(s, c.delays);
      const r = correlationMatrix(late.s);
      const amplitudes = late.userOf.map((k) => c.amplitudes[k]);
      const ber = berLinear(identity(r.rows), r, amplitudes, sigmaFromEbN0Db(c.ebN0Db), 0);
      expect(relative(ber, c.ber)).toBeLessThan(1e-9);
    }
  });

  it('matched filter with a jammer', () => {
    for (const c of golden.jammed) {
      const s = column(c.chips);
      const jammer: Jammer = {
        power: 10 ** (c.jammerDb / 10) / c.chips.length,
        frequency: c.frequency,
      };
      const swing = jammerSwing(jammer, s.data);
      const ber = berLinear(identity(1), identity(1), [1], sigmaFromEbN0Db(c.ebN0Db), 0, swing);
      expect(relative(ber, c.ber)).toBeLessThan(1e-9);
    }
  });
});

describe('simulation against theory', () => {
  const base = { nChips: 15, amplitudesDb: [0], seed: 2124 };
  const cases: LinkConfig[] = [
    { ...base, family: 'random', jammerDb: 10, jammerFrequency: 3 },
    { ...base, family: 'random', jammerDb: 5, jammerFrequency: 0 },
    { ...base, family: 'gold', nChips: 31, amplitudesDb: [0, 3], delayChips: 9 },
    { ...base, family: 'walsh', nChips: 32, amplitudesDb: [0, 0], delayChips: 1 },
    { ...base, family: 'random', amplitudesDb: [0, 6, 6], delayChips: 4, jammerDb: 3 },
  ];
  it.each(cases)('%o', (config) => {
    const link = buildLink(config);
    const sigma = sigmaFromEbN0Db(5);
    const theory = theoryPoint(link, 5).ber;
    const kinds = (['mf', 'mmse', 'decorrelator'] as const).filter((k) => theory[k] !== undefined);
    const simulation = new BerSimulation(
      link,
      sigma,
      kinds.map((k) => createDetector(k, link.r, link.amplitudes, sigma)),
      { minErrors: Infinity, minBits: 0, maxBits: 200_000, watchedUser: 0 },
      new Rng(7, 0),
    );
    while (!simulation.done) simulation.runBlock();
    simulation.tallies.forEach(({ errors, bits }, i) => {
      const { low, high } = wilsonInterval(errors[0], bits, Z_9999);
      expect(theory[kinds[i]]).toBeGreaterThanOrEqual(low);
      expect(theory[kinds[i]]).toBeLessThanOrEqual(high);
    });
  });
});

it('processing gain, measured on the waveform, is 10 log10 N within 0.5 dB', () => {
  for (const nChips of [15, 31, 63]) {
    const rng = new Rng(11, nChips);
    const code = randomCodes(nChips, 1, rng).data;
    const power = 1;
    let before = 0;
    let after = 0;
    const bitsPerTone = 2000;
    // Every frequency k/T the chip rate can represent.
    for (let f = 0; f < nChips; f++) {
      const jam = jammerSource({ power, frequency: f }, nChips);
      for (let n = 0; n < bitsPerTone; n++) {
        const r = new Float64Array(nChips);
        jam(r, rng);
        let y = 0;
        for (let i = 0; i < nChips; i++) {
          y += code[i] * r[i];
          before += r[i] ** 2 / nChips;
        }
        after += y * y;
      }
    }
    // The signal has power 1/N per chip before despreading and 1 after it.
    const gainDb = 10 * Math.log10(before * nChips) - 10 * Math.log10(after);
    expect(Math.abs(gainDb - 10 * Math.log10(nChips))).toBeLessThan(0.5);
  }
});

it('processing gain at one frequency follows the spectrum of the code', () => {
  const code = randomCodes(15, 1, new Rng(3, 0)).data;
  let mean = 0;
  for (let f = 0; f < 15; f++) mean += toneResponse(code, f) / 15;
  expect(mean).toBeCloseTo(1, 12);
  expect(processingGainDb([1], 0)).toBeCloseTo(0, 12);
});

describe('delays', () => {
  it('no delay leaves the link unchanged', () => {
    const config: LinkConfig = { family: 'gold', nChips: 31, amplitudesDb: [0, 3], seed: 1 };
    expect(buildLink({ ...config, delayChips: 0 })).toEqual(buildLink(config));
  });

  it('a delayed code keeps its energy, split between two bits', () => {
    const { s } = delayCodes(goldCodes(2), [0, 12]);
    let energy = 0;
    for (let i = 0; i < 31; i++) energy += at(s, i, 1) ** 2 + at(s, i, 2) ** 2;
    expect(energy).toBeCloseTo(1, 12);
  });

  it('some Walsh pairs collide completely, no Gold pair leaks more than 17/31', () => {
    const worst = (s: ReturnType<typeof goldCodes>, pairs: [number, number][]) =>
      Math.max(
        ...pairs.flatMap(([a, b]) =>
          Array.from({ length: s.rows }, (_, d) => worstLeak(s, a, b, d)),
        ),
      );
    expect(worst(walshCodes(32, 32), [[2, 3]])).toBe(1);
    const all: [number, number][] = [];
    for (let a = 0; a < 33; a++) for (let b = 0; b < 33; b++) if (a !== b) all.push([a, b]);
    expect(worst(goldCodes(33), all)).toBeCloseTo(17 / 31, 12);
  });
});
