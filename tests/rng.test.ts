import { describe, expect, it } from 'vitest';
import { exp, log } from '../src/core/elementary';
import { Rng } from '../src/core/rng';

describe('elementary functions', () => {
  it('match Math.log and Math.exp to 1e-14', () => {
    for (let x = 1e-9; x < 1e9; x *= 1.37) {
      expect(Math.abs(log(x) - Math.log(x))).toBeLessThan(
        1e-14 * Math.max(1, Math.abs(Math.log(x))),
      );
    }
    for (let x = -700; x < 700; x += 0.731) {
      expect(Math.abs(exp(x) / Math.exp(x) - 1)).toBeLessThan(1e-14);
    }
  });
});

describe('Rng', () => {
  it('repeats itself for the same seed and stream, and only then', () => {
    const draw = (seed: number, stream: number) => {
      const rng = new Rng(seed, stream);
      return Array.from({ length: 8 }, () => rng.uint32());
    };
    expect(draw(7, 0)).toEqual(draw(7, 0));
    expect(draw(7, 0)).not.toEqual(draw(8, 0));
    expect(draw(7, 0)).not.toEqual(draw(7, 1));
  });

  it('gives Gaussian samples with the right moments and tail', () => {
    const rng = new Rng(2026);
    const n = 1_000_000;
    let m1 = 0;
    let m2 = 0;
    let m4 = 0;
    let tail = 0;
    for (let i = 0; i < n; i++) {
      const x = rng.gaussian();
      m1 += x;
      m2 += x * x;
      m4 += x ** 4;
      if (x > 3) tail++;
    }
    // Bounds are 5 standard deviations of each estimator.
    expect(Math.abs(m1 / n)).toBeLessThan(5 / Math.sqrt(n));
    expect(Math.abs(m2 / n - 1)).toBeLessThan(5 * Math.sqrt(2 / n));
    expect(Math.abs(m4 / n - 3)).toBeLessThan(5 * Math.sqrt(96 / n));
    const q3 = 1.349898e-3;
    expect(Math.abs(tail / n - q3)).toBeLessThan(5 * Math.sqrt(q3 / n));
  });

  it('gives balanced bits', () => {
    const rng = new Rng(1);
    let sum = 0;
    for (let i = 0; i < 100_000; i++) sum += rng.bit();
    expect(Math.abs(sum)).toBeLessThan(5 * Math.sqrt(100_000));
  });
});
