import { describe, expect, it } from 'vitest';
import { linearDetectorMatrix, type LinearKind } from '../src/core/detectors';
import { buildLink } from '../src/core/link';
import { at } from '../src/core/matrix';
import { pulseSpectrum } from '../src/core/spectrum';
import { berLinear, berSingleUser, sigmaFromEbN0Db } from '../src/core/theory';
import { normalizeState, type LabState } from '../src/lib/state';
import { fromHash, toHash } from '../src/lib/url';
import { SCENES } from '../src/scenes/scenes';

const scene = (id: string) => SCENES.find((s) => s.id === id)!;

function theory(kind: LinearKind, state: LabState): number {
  const { r, amplitudes } = buildLink(state);
  const sigma = sigmaFromEbN0Db(state.ebN0Db);
  return berLinear(linearDetectorMatrix(kind, r, amplitudes, sigma), r, amplitudes, sigma, 0);
}
const alone = (state: LabState) => berSingleUser(1, sigmaFromEbN0Db(state.ebN0Db));

describe('scene links', () => {
  it('every scene opens from its link, unchanged or modified', () => {
    for (const s of SCENES) {
      expect(normalizeState(s.state)).toEqual(s.state);
      expect(fromHash(toHash(s))).toEqual({ scene: s, state: s.state });
      const changed = normalizeState({ ...s.state, ebN0Db: 9.5, seed: 5 });
      expect(fromHash(toHash(s, changed))).toEqual({ scene: s, state: changed });
    }
  });

  it('no hash opens the first scene, #lab the free lab', () => {
    expect(fromHash('').scene).toBe(SCENES[0]);
    expect(fromHash('#scene=nope').scene).toBe(SCENES[0]);
    expect(fromHash('#lab&ebn0=3')).toMatchObject({ scene: null, state: { ebN0Db: 3 } });
  });
});

describe('claims made in the scene texts', () => {
  it('orthogonal: user 1 is read as if alone, even with user 2 at +30 dB', () => {
    const { state } = scene('orthogonal');
    for (const db of [0, 30]) {
      const ber = theory('mf', { ...state, amplitudesDb: [0, db] });
      expect(ber / alone(state)).toBeCloseTo(1, 9);
    }
  });

  it('orthogonal: no user gets the all-ones code, which does not spread', () => {
    const { s } = buildLink(scene('orthogonal').state);
    for (let k = 0; k < s.cols; k++) {
      let sum = 0;
      for (let i = 0; i < s.rows; i++) sum += at(s, i, k);
      expect(sum).toBeCloseTo(0, 12);
    }
  });

  it('interference: correlation 0.43, over 20 times the errors, 16% at +6 dB', () => {
    const { state } = scene('interference');
    expect(at(buildLink(state).r, 0, 1)).toBeCloseTo(0.43, 2);
    expect(theory('mf', state) / alone(state)).toBeGreaterThan(20);
    expect(theory('mf', { ...state, amplitudesDb: [0, 6] })).toBeCloseTo(0.16, 2);
  });

  it('near-far: 29% errors, leaks up to twice the signal, above 25% without noise to blame', () => {
    const { state } = scene('near-far');
    expect(theory('mf', state)).toBeCloseTo(0.29, 2);
    expect(theory('mf', { ...state, ebN0Db: 14 })).toBeGreaterThan(0.25);
    const { r, amplitudes } = buildLink(state);
    const leak = [1, 2, 3].reduce((sum, j) => sum + Math.abs(at(r, 0, j)) * amplitudes[j], 0);
    expect(leak).toBeGreaterThan(2);
    expect(leak).toBeLessThan(2.3);
  });
});

it('spectrum: spreading keeps the energy and lowers the peak', () => {
  const { s } = buildLink(scene('one-user').state);
  const chips = Array.from({ length: s.rows }, (_, i) => at(s, i, 0));
  const measure = (pulse: number[]) => {
    let area = 0;
    let peak = 0;
    const step = 0.05;
    for (let f = -3000; f < 3000; f += step) {
      const p = pulseSpectrum(pulse, f);
      area += p * step;
      peak = Math.max(peak, p);
    }
    return { area, peak };
  };
  const narrow = measure([1]);
  const wide = measure(chips);
  expect(narrow.peak).toBeCloseTo(1, 6);
  // The tails beyond the integration range hold less than 1% of the energy.
  expect(Math.abs(narrow.area - 1)).toBeLessThan(0.01);
  expect(Math.abs(wide.area - 1)).toBeLessThan(0.01);
  expect(wide.peak).toBeLessThan(0.3);
});
