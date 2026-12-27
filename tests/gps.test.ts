import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Acquisition, MARGIN_DB, type Peak, type Samples } from '../src/core/gps/acquisition';
import { fault, toneRatio } from '../src/core/gps/quality';
import { addNoise, matches } from '../src/core/gps/bury';
import { caCode, SATELLITES, unusedCodes } from '../src/core/gps/cacode';
import { cancelSatellite } from '../src/core/gps/cancel';
import { Fft } from '../src/core/gps/fft';
import { findSubframe, follow, readWord, toBits, toUtc } from '../src/core/gps/message';
import { geodetic, satelliteAt, type Orbit } from '../src/core/gps/orbit';
import { dopplerCheck, locate, rms, type Measure } from '../src/core/gps/position';
import { refine, type Lock } from '../src/core/gps/tracking';
import { Rng } from '../src/core/rng';
import { nearestCity } from '../src/lib/cities';
import { decode, RECORDINGS } from '../src/lib/recordings';
import golden from './golden/gps.json';

// Set before the comparison: fractions of what the page prints or draws.
const DB = 0.05;
const DOPPLER_HZ = 5;
const CHIPS = 0.05;
const LONG = { timeout: 60_000 };

function load(name: keyof typeof RECORDINGS): Samples {
  const { file, format, sampleRateHz } = RECORDINGS[name];
  const bytes = readFileSync(new URL(`../public/gps/${file}`, import.meta.url));
  return decode(new Uint8Array(bytes).buffer, format, sampleRateHz);
}

const prns = Array.from({ length: SATELLITES }, (_, i) => i + 1);

function survey(x: Samples, periods: number) {
  const search = new Acquisition(x, { periods, maxDopplerHz: 6000 });
  const unusedMaxDb = Math.max(...unusedCodes().map((c) => search.search(c).peakToMedianDb));
  const peaks = new Map(prns.map((prn) => [prn, search.search(caCode(prn))]));
  const found = prns.filter((p) => peaks.get(p)!.peakToMedianDb > unusedMaxDb + MARGIN_DB);
  return { unusedMaxDb, peaks, found };
}

interface Reference {
  unusedMaxDb: number;
  satellites: Record<string, { ratioDb: number; dopplerHz: number; phaseSamples: number }>;
}

function compare(mine: ReturnType<typeof survey>, reference: Reference) {
  expect(Math.abs(mine.unusedMaxDb - reference.unusedMaxDb)).toBeLessThan(DB);
  for (const prn of prns) {
    const theirs = reference.satellites[String(prn)];
    expect(Math.abs(mine.peaks.get(prn)!.peakToMedianDb - theirs.ratioDb)).toBeLessThan(DB);
  }
  for (const prn of mine.found) {
    const { dopplerHz, codePhaseSamples } = mine.peaks.get(prn)!;
    const theirs = reference.satellites[String(prn)];
    expect([dopplerHz, codePhaseSamples]).toEqual([theirs.dopplerHz, theirs.phaseSamples]);
  }
}

describe('C/A codes', () => {
  it('start as in IS-GPS-200, table 3-Ia', () => {
    const octal = { 1: '1440', 2: '1620', 3: '1710', 6: '1455', 12: '1750', 32: '1712' };
    for (const [prn, expected] of Object.entries(octal)) {
      const bits = Array.from(caCode(Number(prn)).slice(0, 10), (c) => (c < 0 ? 1 : 0)).join('');
      expect(parseInt(bits, 2).toString(8)).toBe(expected);
    }
  });

  it('match the reference, which builds them from delays instead of taps', () => {
    for (const prn of prns) {
      const bits = Array.from(caCode(prn).slice(0, 20), (c) => (c < 0 ? 1 : 0)).join('');
      expect(bits).toBe(golden.codes[String(prn) as keyof typeof golden.codes]);
    }
  });

  it('correlate with three values only, unused ones included', () => {
    const codes = [...prns.map(caCode), ...unusedCodes()];
    const values = new Set<number>();
    for (let a = 0; a < codes.length; a += 3) {
      for (let b = a + 1; b < codes.length; b += 2) {
        for (let shift = 0; shift < 1023; shift += 7) {
          let sum = 0;
          for (let i = 0; i < 1023; i++) sum += codes[a][i] * codes[b][(i + shift) % 1023];
          values.add(sum);
        }
      }
    }
    expect([...values].sort((p, q) => p - q)).toEqual([-65, -1, 63]);
  });
});

describe('FFT', () => {
  it('equals the direct sum for the sizes of real sample rates', () => {
    const rng = new Rng(5);
    for (const n of [16, 77, 2000, 2048]) {
      const re = Float64Array.from({ length: n }, () => rng.gaussian());
      const im = Float64Array.from({ length: n }, () => rng.gaussian());
      const outRe = re.slice();
      const outIm = im.slice();
      new Fft(n).forward(outRe, outIm);
      for (const k of [0, 1, 5, n - 1]) {
        let sr = 0;
        let si = 0;
        for (let i = 0; i < n; i++) {
          const angle = (-2 * Math.PI * ((i * k) % n)) / n;
          sr += re[i] * Math.cos(angle) - im[i] * Math.sin(angle);
          si += re[i] * Math.sin(angle) + im[i] * Math.cos(angle);
        }
        expect(outRe[k]).toBeCloseTo(sr, 8);
        expect(outIm[k]).toBeCloseTo(si, 8);
      }
    }
  });
});

/** A satellite of known strength in noise of known strength. */
function synthetic(prn: number, amplitude: number, dopplerHz: number, delay: number): Samples {
  const rng = new Rng(11);
  const sampleRateHz = 2.048e6;
  const code = caCode(prn);
  const n = 2048 * 10;
  const re = new Float32Array(n);
  const im = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const chip = Math.floor(((i - delay + 2048) * 1023) / 2048) % 1023;
    const phase = (2 * Math.PI * dopplerHz * i) / sampleRateHz;
    re[i] = amplitude * code[chip] * Math.cos(phase) + rng.gaussian();
    im[i] = amplitude * code[chip] * Math.sin(phase) + rng.gaussian();
  }
  return { re, im, sampleRateHz };
}

describe('acquisition', () => {
  it('finds a satellite 20 dB below the noise where it was put', LONG, () => {
    // Amplitude 0.14 against two components of variance 1: power 0.02 against 2.
    const { found, peaks } = survey(synthetic(7, 0.1414, 2000, 700), 10);
    expect(found).toEqual([7]);
    expect(peaks.get(7)).toMatchObject({ dopplerHz: 2000, codePhaseSamples: 700 });
  });

  it('finds nothing in noise alone', LONG, () => {
    expect(survey(synthetic(7, 0, 0, 0), 10).found).toEqual([]);
  });

  it('finds the seven satellites of the first recording, like the reference', LONG, () => {
    const mine = survey(load('patch'), 10);
    expect(mine.found).toEqual([2, 11, 12, 22, 25, 31, 32]);
    compare(mine, golden.patch);
  });
});

describe('removing the loudest satellite', () => {
  it('uncovers three more, like the reference', { timeout: 120_000 }, () => {
    const x = load('dish');
    const before = survey(x, 100);
    expect(before.found).toEqual([6]);
    compare(before, golden.dish);

    const code = caCode(6);
    const after = survey(cancelSatellite(x, code, refine(x, code, before.peaks.get(6)!)), 100);
    expect(after.found).toEqual([11, 14, 19]);
    // Two ways of fitting the same replicas: a little more room than for one search.
    expect(Math.abs(after.unusedMaxDb - golden.dishWithout6.unusedMaxDb)).toBeLessThan(0.3);
    for (const prn of after.found) {
      const theirs = golden.dishWithout6.satellites[String(prn) as '11'];
      expect(Math.abs(after.peaks.get(prn)!.peakToMedianDb - theirs.ratioDb)).toBeLessThan(0.3);
      expect(after.peaks.get(prn)!.dopplerHz).toBe(theirs.dopplerHz);
    }
  });
});

describe('position', () => {
  const sky = JSON.parse(
    readFileSync(new URL('../public/gps/orbits.json', import.meta.url), 'utf8'),
  ) as { startS: number; orbits: Orbit[] };
  const reference = golden.measures as Record<string, Lock>;
  const given: Measure[] = sky.orbits.map((orbit) => ({ orbit, ...reference[orbit.prn] }));
  const without = (measures: Measure[], prn: number) => measures.filter((m) => m.orbit.prn !== prn);
  const distance = (a: readonly number[], b: readonly number[]) =>
    Math.hypot(...a.map((v, j) => v - b[j]));

  it('puts satellites at the height of the GPS orbits', () => {
    for (const orbit of sky.orbits) {
      const radius = Math.hypot(...satelliteAt(orbit, sky.startS).position);
      expect(Math.abs(radius - 26_560_000)).toBeLessThan(600_000);
    }
  });

  it('solves the equations like the reference, whichever satellite is left out', () => {
    const good = locate(without(given, 11), sky.startS).position;
    for (const [name, theirs] of Object.entries(golden.fixes)) {
      const fix = locate(name === 'all' ? given : without(given, Number(name)), sky.startS);
      fix.residuals.forEach((r, i) => {
        expect(Math.abs(r - theirs.residuals[i])).toBeLessThan(0.1);
      });
      expect(Math.abs(fix.timeErrorS - theirs.timeErrorS)).toBeLessThan(1e-3);
      expect(Math.abs(distance(fix.position, good) - theirs.metresFromGood)).toBeLessThan(1);
    }
  });

  it('does not depend on the time given, within half a minute', () => {
    const six = without(given, 11);
    const right = locate(six, sky.startS).position;
    for (const error of [-30, 30]) {
      expect(distance(locate(six, sky.startS + error).position, right)).toBeLessThan(0.1);
    }
  });

  it('finds the Doppler shifts the orbits predict, like the reference', () => {
    const fix = locate(without(given, 11), sky.startS);
    const check = dopplerCheck(given, fix.position, sky.startS + fix.timeErrorS);
    const theirs = golden.doppler;
    // The reference takes velocities in a frame that does not turn; here ranges are differenced.
    expect(Math.abs(check.offsetHz - theirs.offsetHz)).toBeLessThan(0.05);
    given.forEach((m, i) => {
      const prn = String(m.orbit.prn) as '11';
      expect(Math.abs(check.predictedHz[i] - theirs.predictedHz[prn])).toBeLessThan(0.05);
      expect(Math.abs(check.residualsHz[i] - theirs.residualsHz[prn])).toBeLessThan(0.05);
      // Satellite 11 included: its fault is not in its motion along the line of sight.
      expect(Math.abs(check.residualsHz[i])).toBeLessThan(1);
    });
    expect(Math.abs(check.residualsHz.reduce((s, v) => s + v, 0))).toBeLessThan(1e-6);
  });

  it('goes from samples to the faulty satellite, near Madrid', LONG, () => {
    const x = load('patch');
    const search = new Acquisition(x);
    const measures = sky.orbits.map((orbit) => {
      const code = caCode(orbit.prn);
      return { orbit, ...refine(x, code, search.search(code)) };
    });
    for (const m of measures) {
      const theirs = reference[m.orbit.prn];
      expect(Math.abs(m.dopplerHz - theirs.dopplerHz)).toBeLessThan(DOPPLER_HZ);
      expect(Math.abs(m.startChips - theirs.startChips)).toBeLessThan(CHIPS);
    }
    const misses = sky.orbits.map(({ prn }) => ({
      prn,
      rms: rms(locate(without(measures, prn), sky.startS).residuals),
    }));
    expect(misses.filter((m) => m.rms < 10).map((m) => m.prn)).toEqual([11]);
    expect(sky.orbits.filter((o) => o.health !== 0).map((o) => o.prn)).toEqual([11]);
    const { lat, lon } = geodetic(locate(without(measures, 11), sky.startS).position);
    expect(nearestCity(lat, lon).name).toBe('Madrid');
  });

  it('refuses fewer than five satellites', () => {
    expect(() => locate(given.slice(0, 4), sky.startS)).toThrow(RangeError);
  });
});

describe('navigation message', () => {
  const x = load('dishLong');
  const code = caCode(6);
  const peak: Peak = new Acquisition(x).search(code);
  const { first, bits } = toBits(follow(x, code, refine(x, code, peak, 100)));
  const subframe = findSubframe(bits)!;

  it('holds the time the reference reads', () => {
    expect(first).toBe(golden.message.first);
    expect(subframe).toMatchObject({
      start: golden.message.start,
      number: 1,
      timeOfWeekS: golden.message.timeOfWeekS,
      week: golden.message.week,
    });
    // The dish recording was made on 14 February 2026, says its author.
    const now = Date.UTC(2026, 11, 27);
    expect(toUtc(subframe.week!, subframe.timeOfWeekS, now).toISOString()).toBe(
      '2026-02-14T20:27:12.000Z',
    );
  });

  it('reads the same time with every bit inverted', () => {
    const { timeOfWeekS, week } = findSubframe(bits.map((b) => 1 - b))!;
    expect([timeOfWeekS, week]).toEqual([subframe.timeOfWeekS, subframe.week]);
  });

  it('is refused if any one bit is wrong', () => {
    for (let i = 0; i < 90; i++) {
      const wrong = bits.slice();
      wrong[subframe.start + i] ^= 1;
      expect(findSubframe(wrong)).toBeNull();
    }
  });

  it('checks parity with the two bits before the word', () => {
    expect(readWord(bits, 1)).toBeNull();
    expect(readWord(bits, subframe.start)).not.toBeNull();
  });
});

describe('recording formats', () => {
  it('give the same samples from every format', () => {
    const values = [3, -4, 100, -128, -50, 7, 0, 1];
    const from = (data: ArrayBufferView, format: 'i8' | 'i16' | 'f32') =>
      decode(new Uint8Array(data.buffer.slice(0) as ArrayBuffer).buffer, format, 2e6);
    const expected = from(Int8Array.from(values), 'i8');
    expect(from(Int16Array.from(values), 'i16')).toEqual(expected);
    expect(from(Float32Array.from(values), 'f32')).toEqual(expected);
    const unsigned = decode(Uint8Array.from(values, (v) => v + 128).buffer, 'u8', 2e6);
    unsigned.re.forEach((v, i) => expect(v).toBeCloseTo(expected.re[i], 4));
  });
});

describe('burying a satellite', () => {
  const x = load('patch');
  const codes = [caCode(12), ...unusedCodes()];
  const place = golden.patch.satellites['12'].phaseSamples;

  it('adds the power it says', () => {
    const power = ({ re, im }: Samples) => re.reduce((s, v, i) => s + v * v + im[i] ** 2, 0);
    const gainDb = 10 * Math.log10(power(addNoise(x, 12, 1)) / power(x));
    expect(Math.abs(gainDb - 12)).toBeLessThan(0.1);
    expect(addNoise(x, 12, 1).re).toEqual(addNoise(x, 12, 1).re);
  });

  it('loses it in 1 ms and finds it in 32, at 12 dB more noise', LONG, () => {
    let early = 0;
    let late = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const [mine, ...others] = matches(addNoise(x, 12, seed), codes, -250);
      const found = (p: number) =>
        Math.abs(mine[p].codePhaseSamples - place) <= 1 &&
        mine[p].levelDb > Math.max(...others.map((c) => c[p].levelDb)) + MARGIN_DB;
      if (found(0)) early++;
      if (found(31)) late++;
    }
    expect([early, late]).toEqual([0, 40]);
  });
});

describe('recordings that must not be searched', () => {
  const rate = 2.048e6;
  const toned = (tones: number[], ratio: number, seed: number, sampleRateHz = rate): Samples => {
    const n = (sampleRateHz / 1000) * 10;
    const rng = new Rng(seed);
    const amplitude = Math.sqrt((ratio * 1023 * 1000) / sampleRateHz / tones.length);
    const re = new Float32Array(n);
    const im = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      re[i] = rng.gaussian() * Math.SQRT1_2;
      im[i] = rng.gaussian() * Math.SQRT1_2;
      for (const f of tones) {
        const angle = (2 * Math.PI * f * i) / sampleRateHz;
        re[i] += amplitude * Math.cos(angle);
        im[i] += amplitude * Math.sin(angle);
      }
    }
    return { re, im, sampleRateHz };
  };

  it('refuses a file of equal bytes, whatever the byte', () => {
    for (const byte of [0, 77, 127, 128, 255]) {
      const data = new Uint8Array(4000 * 2 * 20).fill(byte);
      expect(fault(decode(data.buffer, 'u8', 4e6))).toBe('constant');
      expect(fault(decode(data.buffer, 'i8', 4e6))).toBe('constant');
    }
  });

  it('refuses numbers read in the wrong format', () => {
    // 16-bit noise opened as 32-bit floats: exponents all over the place.
    const rng = new Rng(5);
    const words = new Int16Array(2048 * 4 * 10).map(() => Math.round(300 * rng.gaussian()));
    expect(fault(decode(words.buffer, 'f32', rate))).toBe('misread');
  });

  it('refuses strong tones: one, two, far from the centre, at other sample rates', () => {
    const cases = [[1234], [-5310.5], [2100, -3333], [612_345], [100, 40_250, -90_000]];
    cases.forEach((tones, i) => {
      for (const sampleRateHz of [rate, 4e6, 10e6]) {
        expect(fault(toned(tones, 4, 100 + i, sampleRateHz))).toBe('tone');
        const measured = toneRatio(toned(tones, 4, 100 + i, sampleRateHz));
        expect(Math.abs(10 * Math.log10(measured / 4))).toBeLessThan(1);
      }
    });
  });

  it('accepts noise, a weak tone and the real recordings', () => {
    expect(fault(toned([1234], 0, 7))).toBeNull();
    expect(fault(toned([1234], 0.5, 8))).toBeNull();
    expect(fault(load('patch'))).toBeNull();
    expect(fault(load('dish'))).toBeNull();
  });
});
