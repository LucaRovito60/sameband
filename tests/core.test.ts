import { describe, expect, it } from 'vitest';
import { correlationMatrix, goldCodes, randomCodes, walshCodes } from '../src/core/codes';
import {
  applyLinear,
  createDetector,
  linearDetectorMatrix,
  mlDetector,
  type DetectorKind,
} from '../src/core/detectors';
import { at, fromRows, inverse, SingularMatrixError, type Matrix } from '../src/core/matrix';
import { Rng } from '../src/core/rng';
import { wilsonInterval } from '../src/core/stats';
import {
  berDecorrelator,
  berLinear,
  berSingleUser,
  qFunction,
  sigmaFromEbN0Db,
} from '../src/core/theory';
import codesGolden from './golden/codes.json';
import detectorsGolden from './golden/detectors.json';
import theoryGolden from './golden/theory.json';

const RTOL = 1e-9;

/** Relative comparison; the absolute term only covers entries that are zero up to rounding. */
function expectClose(actual: number, expected: number, atol = 0) {
  const error = Math.abs(actual - expected);
  if (!(error <= RTOL * Math.abs(expected) + atol)) {
    throw new Error(`expected ${expected}, got ${actual}`);
  }
}

function expectMatrix(actual: Matrix, expected: number[][]) {
  expect([actual.rows, actual.cols]).toEqual([expected.length, expected[0].length]);
  expected.forEach((row, i) => row.forEach((x, j) => expectClose(at(actual, i, j), x, 1e-13)));
}

/** S from integer chips, one row per user. */
function fromChips(chips: number[][]): Matrix {
  const n = chips[0].length;
  return fromRows(chips[0].map((_, i) => chips.map((code) => code[i] / Math.sqrt(n))));
}

const signs = (s: Matrix) =>
  Array.from({ length: s.cols }, (_, k) =>
    Array.from({ length: s.rows }, (_, i) => Math.sign(at(s, i, k))),
  );

describe('spreading codes', () => {
  it('match the reference chip by chip', () => {
    expect(signs(walshCodes(8, 8))).toEqual(codesGolden['walsh-8'].chips);
    expect(signs(walshCodes(16, 5))).toEqual(codesGolden['walsh-16'].chips);
    expect(signs(goldCodes(33))).toEqual(codesGolden['gold-31'].chips);
  });

  it('give the reference correlation matrices', () => {
    for (const { chips, R } of Object.values(codesGolden)) {
      expectMatrix(correlationMatrix(fromChips(chips)), R);
    }
  });

  it('Gold: periodic cross-correlations take the values -9, -1 and 7 only', () => {
    const codes = signs(goldCodes(33));
    const values = new Set<number>();
    for (let i = 0; i < 33; i++) {
      for (let j = i + 1; j < 33; j++) {
        for (let shift = 0; shift < 31; shift++) {
          values.add(codes[i].reduce((sum, c, t) => sum + c * codes[j][(t + shift) % 31], 0));
        }
      }
    }
    expect([...values].sort((a, b) => a - b)).toEqual([-9, -1, 7]);
  });

  it('random: unit norm, and adding a user keeps the existing codes', () => {
    const four = signs(randomCodes(15, 4, new Rng(3)));
    const five = signs(randomCodes(15, 5, new Rng(3)));
    expect(five.slice(0, 4)).toEqual(four);
    expect(at(correlationMatrix(randomCodes(15, 4, new Rng(3))), 2, 2)).toBe(1);
  });

  it('reject impossible sizes', () => {
    expect(() => walshCodes(12, 2)).toThrow(RangeError);
    expect(() => walshCodes(8, 9)).toThrow(RangeError);
    expect(() => goldCodes(34)).toThrow(RangeError);
  });
});

describe('matrix inverse', () => {
  it('gives M M^-1 = I up to K = 16', () => {
    const r = correlationMatrix(goldCodes(16));
    const inv = inverse(r);
    for (let i = 0; i < 16; i++) {
      for (let j = 0; j < 16; j++) {
        let sum = 0;
        for (let l = 0; l < 16; l++) sum += at(r, i, l) * at(inv, l, j);
        expect(Math.abs(sum - (i === j ? 1 : 0))).toBeLessThan(1e-12);
      }
    }
  });

  it('needs pivoting for a zero on the diagonal', () => {
    expectMatrix(
      inverse(
        fromRows([
          [0, 2],
          [4, 0],
        ]),
      ),
      [
        [0, 0.25],
        [0.5, 0],
      ],
    );
  });

  it('reports singular matrices', () => {
    const repeated = correlationMatrix(
      fromChips([
        [1, 1, -1],
        [1, 1, -1],
      ]),
    );
    expect(() => inverse(repeated)).toThrow(SingularMatrixError);
    // More users than chips: the codes cannot be linearly independent.
    const crowded = correlationMatrix(randomCodes(7, 9, new Rng(1)));
    expect(() => inverse(crowded)).toThrow(SingularMatrixError);
    // The MMSE matrix still exists.
    expect(() => linearDetectorMatrix('mmse', crowded, Array(9).fill(1), 0.3)).not.toThrow();
  });
});

describe('detectors against the reference', () => {
  for (const [name, g] of Object.entries(detectorsGolden)) {
    it(name, () => {
      const r = correlationMatrix(fromChips(g.chips));
      const sigma = sigmaFromEbN0Db(g.ebN0Db);
      expectClose(sigma, g.sigma);
      const dec = linearDetectorMatrix('decorrelator', r, g.amplitudes, sigma);
      const mmse = linearDetectorMatrix('mmse', r, g.amplitudes, sigma);
      expectMatrix(dec, g.decorrelatorMatrix);
      expectMatrix(mmse, g.mmseMatrix);
      for (const [kind, expected] of Object.entries(g.decisions)) {
        const detect = createDetector(kind as DetectorKind, r, g.amplitudes, sigma);
        const decisions = new Int8Array(g.amplitudes.length);
        g.y.forEach((y, i) => {
          detect(Float64Array.from(y), decisions);
          expect(Array.from(decisions), `${kind}, interval ${i}`).toEqual(expected[i]);
        });
      }
    });
  }

  it('MMSE tends to the decorrelator for small noise and to the matched filter for large noise', () => {
    const r = correlationMatrix(goldCodes(4));
    const amplitudes = [1, 1, 1, 1];
    const dec = linearDetectorMatrix('decorrelator', r, amplitudes, 1);
    const quiet = linearDetectorMatrix('mmse', r, amplitudes, 1e-6);
    quiet.data.forEach((x, i) => expect(Math.abs(x - dec.data[i])).toBeLessThan(1e-9));
    // Up to a positive scale, which does not change the signs.
    const sigma = 1e4;
    const loud = linearDetectorMatrix('mmse', r, amplitudes, sigma);
    const y = Float64Array.from([0.3, -1.2, 0.8, 2]);
    const soft = applyLinear(loud, y, new Float64Array(4));
    soft.forEach((x, k) => expect(Math.abs(x * sigma ** 2 - y[k])).toBeLessThan(1e-6));
  });

  it('refuses the exhaustive search for too many users', () => {
    expect(() => mlDetector(correlationMatrix(goldCodes(11)), Array(11).fill(1))).toThrow(
      RangeError,
    );
  });
});

describe('closed-form error probabilities', () => {
  it('Q function matches the reference', () => {
    for (const [x, q] of theoryGolden.q) expectClose(qFunction(x), q);
  });

  it('BER matches the reference for every user, scenario and Eb/N0', () => {
    const scenarios = detectorsGolden as Record<
      string,
      { chips: number[][]; amplitudes: number[] }
    >;
    for (const g of theoryGolden.ber) {
      const { chips, amplitudes } = scenarios[g.scenario];
      const r = correlationMatrix(fromChips(chips));
      const sigma = sigmaFromEbN0Db(g.ebN0Db);
      amplitudes.forEach((a, k) => {
        expectClose(berSingleUser(a, sigma), g.singleUser[k], 1e-300);
        expectClose(berDecorrelator(r, a, sigma, k), g.decorrelator[k], 1e-300);
        for (const kind of ['mf', 'decorrelator', 'mmse'] as const) {
          const m = linearDetectorMatrix(kind, r, amplitudes, sigma);
          expectClose(berLinear(m, r, amplitudes, sigma, k), g[kind][k], 1e-300);
        }
      });
    }
  });

  it('Wilson interval matches the reference', () => {
    for (const { errors, trials, z, low, high } of theoryGolden.wilson) {
      const interval = wilsonInterval(errors, trials, z);
      expectClose(interval.low, low, 1e-15);
      expectClose(interval.high, high, 1e-15);
    }
  });
});
