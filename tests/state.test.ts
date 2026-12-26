import { describe, expect, it } from 'vitest';
import { buildLink } from '../src/core/link';
import { sigmaFromEbN0Db } from '../src/core/theory';
import { constellations, traceSignals } from '../src/lib/display';
import { formatBer, formatOneIn } from '../src/lib/format';
import { decodeState, DEFAULT_STATE, encodeState, normalizeState } from '../src/lib/state';

describe('state in the URL', () => {
  it('survives a round trip', () => {
    const state = normalizeState({
      family: 'gold',
      nChips: 31,
      amplitudesDb: [0, -4, 17],
      seed: 42,
      ebN0Db: 9.5,
    });
    const text = encodeState(state).toString();
    expect(decodeState(new URLSearchParams(text))).toEqual(state);
  });

  it('writes nothing for the default state', () => {
    expect(encodeState(DEFAULT_STATE).toString()).toBe('');
    expect(decodeState(new URLSearchParams())).toEqual(DEFAULT_STATE);
  });

  it('turns broken links into a state that runs', () => {
    for (const text of [
      'codes=toString&n=-3&db=a_b&ebn0=&seed=1e99',
      'codes=walsh&n=8&db=' + Array(40).fill(99).join('_'),
      'codes=gold&n=8&db=_&ebn0=Infinity',
      'codes=random&n=7&db=0_0_0&seed=-1',
    ]) {
      const state = decodeState(new URLSearchParams(text));
      expect(state).toEqual(normalizeState(state));
      expect(() => buildLink(state)).not.toThrow();
    }
  });

  it('lengthens Walsh codes when users do not fit', () => {
    const state = normalizeState({
      ...DEFAULT_STATE,
      family: 'walsh',
      nChips: 8,
      amplitudesDb: Array(12).fill(0),
    });
    expect(state.nChips).toBe(16);
  });
});

describe('display data', () => {
  const link = buildLink(DEFAULT_STATE);

  it('the sum trace is the sum of the users, and noise is separate', () => {
    const trace = traceSignals(link, 0, 1, 2);
    trace.sum.forEach((x, t) => {
      expect(trace.users.reduce((acc, u) => acc + u[t], 0)).toBeCloseTo(x, 12);
      expect(trace.received[t]).toBeCloseTo(x, 12);
    });
  });

  it('without noise the decorrelator and SIC outputs sit exactly on +-1', () => {
    for (const c of constellations(link, 1e-9, 1, 50)) {
      if (c.kind === 'mf') continue;
      c.x.forEach((x, n) => expect(x).toBeCloseTo(c.bits[n], 6));
      expect(c.errors).toBe(0);
    }
  });

  it('the matched filter shows errors in the near-far case, the others hardly any', () => {
    const [mf, ...rest] = constellations(link, sigmaFromEbN0Db(7), 1, 400);
    expect(mf.errors).toBeGreaterThan(80);
    for (const c of rest) expect(c.errors).toBeLessThan(8);
  });
});

it('formats error rates', () => {
  expect(formatBer(0.2912)).toBe('29.1%');
  expect(formatBer(7.7e-4)).toBe('7.7×10⁻⁴');
  expect(formatBer(0)).toBe('0');
  expect(formatOneIn(0.29)).toBe('1 bit in 3.4');
  expect(formatOneIn(7.7e-4)).toBe('1 bit in 1,300');
});
