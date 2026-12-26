import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { binomialTails, combineFisher } from '../src/core/checker/binomial';
import {
  curvePValue,
  diagnose,
  FALSE_ALARM,
  tailsAgainst,
  type Point,
} from '../src/core/checker/diagnose';
import {
  knownCauses,
  theoryCurve,
  type CauseId,
  type Modulation,
  type Scenario,
} from '../src/core/checker/scenarios';
import type { LinearKind } from '../src/core/detectors';
import {
  checkFromHash,
  checkToHash,
  EMPTY_INPUT,
  parseCodes,
  parsePoints,
  parseScenario,
  toCsv,
  toJson,
  type CheckInput,
} from '../src/lib/checker';
import { EXAMPLES } from '../src/lib/checkerExamples';
import { fromRows, type Matrix } from '../src/core/matrix';
import { Rng } from '../src/core/rng';
import { wilsonInterval, Z_9999 } from '../src/core/stats';

interface Setup {
  chips: number[][];
  amplitudes: number[];
  user: number;
}
interface Golden {
  awgn: { modulation: Modulation; ebN0Db: number; ber: number; ser: number }[];
  natural: { modulation: Modulation; ebN0Db: number; ber: number }[];
  cdma: (Setup & { detector: LinearKind; ebN0Db: number; ber: number })[];
  binomial: { errors: number; trials: number; p: number; lower: number; upper: number }[];
  fisher: { p: number[]; combined: number }[];
  setup: Setup;
}
interface Simulated {
  modulation?: Modulation;
  detector?: LinearKind;
  fault: CauseId | null;
  points: [number, number, number][];
}
const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`./golden/${name}`, import.meta.url), 'utf8'));
const golden: Golden = load('checker.json');
const simulated: Simulated[] = load('checker-simulated.json');

const relative = (a: number, b: number) => Math.abs(a / b - 1);
const unitNorm = (chips: number[][]): Matrix =>
  fromRows(chips.map((row) => row.map((c) => c / Math.sqrt(chips.length))));
const cdma = ({ chips, amplitudes, user }: Setup, detector: LinearKind): Scenario => ({
  kind: 'cdma',
  s: unitNorm(chips),
  amplitudes,
  user,
  detector,
});

describe('against the Python reference', () => {
  it('bit and symbol error rates of BPSK, QPSK and 16-QAM', () => {
    for (const c of golden.awgn) {
      const scenario: Scenario = { kind: c.modulation };
      const theory = theoryCurve(scenario);
      expect(relative(theory(c.ebN0Db), c.ber)).toBeLessThan(1e-9);
      const symbols = knownCauses(scenario, theory).find((x) => x.id === 'symbol-errors');
      if (symbols) expect(relative(symbols.curve(c.ebN0Db), c.ser)).toBeLessThan(1e-9);
    }
  });

  it('QPSK and 16-QAM with natural binary mapping', () => {
    for (const c of golden.natural) {
      const scenario: Scenario = { kind: c.modulation };
      const cause = knownCauses(scenario, theoryCurve(scenario)).find(
        (x) => x.id === 'natural-mapping',
      )!;
      expect(relative(cause.curve(c.ebN0Db), c.ber)).toBeLessThan(1e-9);
    }
  });

  it('CDMA with pasted codes, any user, three detectors', () => {
    for (const c of golden.cdma) {
      expect(relative(theoryCurve(cdma(c, c.detector))(c.ebN0Db), c.ber)).toBeLessThan(1e-9);
    }
  });

  it('exact binomial tails, up to two billion bits', () => {
    for (const c of golden.binomial) {
      const { lower, upper } = binomialTails(c.errors, c.trials, c.p);
      expect(relative(lower, c.lower)).toBeLessThan(1e-9);
      expect(relative(upper, c.upper)).toBeLessThan(1e-9);
    }
  });

  it("Fisher's combination", () => {
    for (const c of golden.fisher) {
      expect(relative(combineFisher(c.p), c.combined)).toBeLessThan(1e-9);
    }
  });
});

/** Which causes give the same curve, so that no data can separate them. */
function sameCurve(scenario: Scenario, id: CauseId): CauseId[] {
  const causes = knownCauses(scenario, theoryCurve(scenario));
  const target = causes.find((c) => c.id === id)!;
  return causes
    .filter((c) => [0, 4, 8].every((db) => relative(c.curve(db), target.curve(db)) < 1e-9))
    .map((c) => c.id);
}

describe('curves from the separate Python simulator', () => {
  const groups = new Map<string, Simulated[]>();
  for (const s of simulated) {
    const name = `${s.modulation ?? `CDMA ${s.detector}`}, ${s.fault ?? 'correct'}`;
    groups.set(name, [...(groups.get(name) ?? []), s]);
  }
  for (const [name, runs] of groups) {
    it(name, () => {
      let kept = 0;
      let detected = 0;
      let exact = 0;
      for (const { modulation, detector, fault, points } of runs) {
        const scenario: Scenario = modulation
          ? { kind: modulation }
          : cdma(golden.setup, detector!);
        const result = diagnose(
          points.map(([ebN0Db, errors, bits]) => ({ ebN0Db, errors, bits })),
          scenario,
        );
        const found = result.causes.filter((c) => c.compatible).map((c) => c.id);
        if (fault) {
          // Whatever the data can or cannot show, a wrong curve never passes a sharp check.
          expect(result.verdict).not.toBe('compatible');
          if (found.includes(fault)) kept++;
        } else if (result.verdict !== 'incompatible') kept++;
        if (result.verdict === 'incompatible') detected++;
        if (found.join() === (fault ? sameCurve(scenario, fault).join() : '')) exact++;
      }
      console.log(
        `${name}: true answer kept ${kept}/${runs.length}, rejected ${detected}, nothing else fits ${exact}`,
      );
      // At a 1% level more than two misses in 20 has a chance of about 0.1%.
      expect(kept).toBeGreaterThanOrEqual(runs.length - 2);
      // The matched filter under strong interference hardly depends on the noise: with half of
      // it the error rate goes from 0.485 to 0.472 at 0 dB, too little for these counts.
      const visible = runs[0].fault && name !== 'CDMA mf, noise-half';
      if (visible) expect(detected).toBeGreaterThanOrEqual(runs.length - 2);
    });
  }
});

describe('counts from libraries written by others', () => {
  const runs: { modulation: Modulation; case: string; points: [number, number, number][] }[] =
    load('external.json');
  // Verdict and compatible causes, the same for QPSK and 16-QAM.
  const expected: Record<string, string> = {
    CommPy: 'incompatible: natural-mapping',
    // Two differences at once, which no single known mistake explains.
    'CommPy, Eb/N0 passed as SNR': 'incompatible: ',
    'CommPy, points in Gray order': 'compatible: ',
    komm: 'compatible: ',
  };
  for (const [name, answer] of Object.entries(expected)) {
    it(name, () => {
      const found = runs
        .filter((r) => r.case === name)
        .map(({ modulation, points }) => {
          const { verdict, causes } = diagnose(
            points.map(([ebN0Db, errors, bits]) => ({ ebN0Db, errors, bits })),
            { kind: modulation },
          );
          return `${verdict}: ${causes
            .filter((c) => c.compatible)
            .map((c) => c.id)
            .join()}`;
        });
      const right = found.filter((f) => f === answer).length;
      console.log(`${name}: ${right} of ${found.length} "${answer}"`);
      expect(found).toHaveLength(20);
      expect(right).toBeGreaterThanOrEqual(18);
    });
  }
});

/** Bit errors of one 16-QAM symbol: two independent 4-level rails with Gray mapping. */
function qam16Errors(rng: Rng, sigma: number): number {
  let errors = 0;
  for (let rail = 0; rail < 2; rail++) {
    const positive = rng.bit() > 0;
    const inner = rng.bit() > 0;
    const x = (positive ? 1 : -1) * (inner ? 1 : 3) + sigma * rng.gaussian();
    if (x > 0 !== positive) errors++;
    if (Math.abs(x) < 2 !== inner) errors++;
  }
  return errors;
}

type Rule = (errors: number, bits: number) => boolean;

function simulate(rng: Rng, kind: 'qpsk' | 'qam16', grid: number[], stop: Rule, block: number) {
  return grid.map((ebN0Db): Point => {
    const ebN0 = 10 ** (ebN0Db / 10);
    const sigma = kind === 'qpsk' ? Math.sqrt(1 / (2 * ebN0)) : Math.sqrt(10 / (8 * ebN0));
    let errors = 0;
    let bits = 0;
    do {
      for (let i = 0; i < block; i += kind === 'qpsk' ? 1 : 4) {
        errors +=
          kind === 'qpsk' ? Number(1 + sigma * rng.gaussian() < 0) : qam16Errors(rng, sigma);
      }
      bits += block;
    } while (!stop(errors, bits));
    return { ebN0Db, errors, bits };
  });
}

describe('false alarms on correct simulations', () => {
  const cases: [string, 'qpsk' | 'qam16', number[], Rule, number][] = [
    ['fixed number of bits', 'qpsk', [0, 1, 2, 3, 4], (_, n) => n >= 2000, 2000],
    ['stop at the 30th error', 'qpsk', [0, 1, 2, 3, 4], (e) => e >= 30, 1],
    ['stop after the block with the 30th error', 'qpsk', [0, 1, 2, 3, 4], (e) => e >= 30, 100],
    ['blocks about as large as the target', 'qpsk', [0, 1, 2, 3, 4], (e) => e >= 30, 300],
    ['16-QAM, fixed number of bits', 'qam16', [0, 2, 4, 6], (_, n) => n >= 2000, 2000],
    ['16-QAM, stop after the block', 'qam16', [0, 2, 4, 6], (e) => e >= 30, 100],
    ['16-QAM at very low Eb/N0', 'qam16', [-10, -9, -8], (_, n) => n >= 2000, 2000],
  ];
  const RUNS = 3000;
  cases.forEach(([name, kind, grid, stop, block], index) => {
    it(`${name}: at most ${100 * FALSE_ALARM}%`, () => {
      const rng = new Rng(2026, 50 + index);
      const theory = theoryCurve({ kind });
      let alarms = 0;
      for (let run = 0; run < RUNS; run++) {
        const points = simulate(rng, kind, grid, stop, block);
        const tails = points.map((p) => binomialTails(p.errors, p.bits, theory(p.ebN0Db)));
        if (curvePValue(tails) < FALSE_ALARM) alarms++;
      }
      console.log(`${name}: ${alarms} false alarms in ${RUNS}`);
      expect(wilsonInterval(alarms, RUNS, Z_9999).low).toBeLessThan(FALSE_ALARM);
    });
  });
});

it('natural mapping is dropped at most 1% of the times when it is the truth', () => {
  const rng = new Rng(2026, 61);
  const scenario: Scenario = { kind: 'qpsk' };
  const cause = knownCauses(scenario, theoryCurve(scenario)).find(
    (c) => c.id === 'natural-mapping',
  )!;
  const RUNS = 3000;
  let dropped = 0;
  let naive = 0;
  for (let run = 0; run < RUNS; run++) {
    const points = [0, 1, 2, 3, 4].map((ebN0Db): Point => {
      const sigma = Math.sqrt(1 / (2 * 10 ** (ebN0Db / 10)));
      let errors = 0;
      const symbols = 2000;
      for (let i = 0; i < symbols; i++) {
        const sent = rng.uint32() >>> 30;
        const one = 1 + sigma * rng.gaussian() < 0;
        const other = 1 + sigma * rng.gaussian() < 0;
        const turn = one && other ? 2 : one ? 1 : other ? 3 : 0;
        const wrong = sent ^ ((sent + turn) & 3);
        errors += (wrong & 1) + (wrong >> 1);
      }
      return { ebN0Db, errors, bits: 2 * symbols };
    });
    if (curvePValue(tailsAgainst(points, cause.curve, cause.spread)) < FALSE_ALARM) dropped++;
    if (curvePValue(tailsAgainst(points, cause.curve)) < FALSE_ALARM) naive++;
  }
  console.log(`natural mapping dropped ${dropped} times in ${RUNS}, ${naive} without correction`);
  expect(wilsonInterval(dropped, RUNS, Z_9999).low).toBeLessThan(FALSE_ALARM);
});

it('the 95% interval of the offset covers the true one', () => {
  const rng = new Rng(2026, 60);
  const RUNS = 300;
  let covered = 0;
  for (let run = 0; run < RUNS; run++) {
    const points = simulate(rng, 'qpsk', [0, 2, 4], (_, n) => n >= 3000, 3000);
    const { offset } = diagnose(points, { kind: 'qpsk' });
    if (offset && offset.low <= 0 && offset.high >= 0) covered++;
  }
  console.log(`offset interval covers the truth in ${covered} of ${RUNS}`);
  const { low, high } = wilsonInterval(covered, RUNS, Z_9999);
  expect(low).toBeLessThan(0.95);
  expect(high).toBeGreaterThan(0.95);
});

describe('input, links and exports', () => {
  const cdmaInput: CheckInput = {
    ...EMPTY_INPUT,
    ...EXAMPLES.find((e) => e.input.kind === 'cdma')!.input,
  };

  it('reads tables as people paste them', () => {
    const expected = [
      { ebN0Db: 0.5, errors: 12, bits: 1000 },
      { ebN0Db: -1, errors: 0, bits: 1e6 },
    ];
    for (const text of [
      '0.5 12 1000\n-1 0 1e6',
      'EbN0,errors,bits\r\n0.5,12,1000\r\n-1,0,1000000\r\n',
      'EbN0;errori;bit\n0,5;12;1000\n-1;0;1000000',
      '\n0.5\t12\t1000\n\n-1\t0\t1000000\n',
    ]) {
      expect(parsePoints(text)).toEqual(expected);
    }
  });

  it('explains what is wrong', () => {
    const problems: [string, RegExp][] = [
      ['', /at least one/],
      ['0 0.0786 10000', /must be a count/],
      ['0 5', /three numbers/],
      ['0 1 10\nfoo 1 10', /Line 2/],
      ['0 11 10', /more errors than bits/],
      ['0 0 0', /at least 1/],
    ];
    for (const [text, message] of problems) expect(() => parsePoints(text)).toThrow(message);
    expect(() => parseScenario({ ...cdmaInput, amplitudes: '1 2' })).toThrow(/there are 4 codes/);
    expect(() => parseScenario({ ...cdmaInput, user: 5 })).toThrow(/from 1 to 4/);
    expect(() => parseScenario({ ...cdmaInput, codes: '1 1\n1' })).toThrow(/different lengths/);
  });

  it('reads a matrix of codes by rows, by columns, in brackets, or as bits', () => {
    const rows = [
      [1, -1, 1],
      [1, 1, -1],
    ];
    expect(parseCodes('1 -1 1\n1 1 -1', 'rows')).toEqual(rows);
    expect(parseCodes('[1 -1 1; 1 1 -1]', 'rows')).toEqual(rows);
    expect(parseCodes('[[1, -1, 1],\n [1, 1, -1]]', 'rows')).toEqual(rows);
    expect(parseCodes('1 1\n-1 1\n1 -1', 'columns')).toEqual(rows);
    expect(parseCodes('0 1 0\n0 0 1', 'rows')).toEqual(rows);
  });

  it('a link reproduces the analysis', () => {
    const real = { ...cdmaInput, codes: '0.5 -1.5\n2 1', amplitudes: '1 2', user: 2 };
    for (const input of [...EXAMPLES.map((e) => ({ ...EMPTY_INPUT, ...e.input })), real]) {
      const hash = checkToHash(input);
      const back = { ...EMPTY_INPUT, ...checkFromHash(hash) };
      expect(checkToHash(back)).toBe(hash);
      const run = (i: CheckInput) => toCsv(diagnose(parsePoints(i.data), parseScenario(i)));
      expect(run(back)).toBe(run(input));
    }
    expect(checkToHash(EMPTY_INPUT)).toBe('#check');
    expect(checkFromHash('#lab')).toBeNull();
    expect(checkFromHash('#check')).toEqual({});
  });

  it('exports hold every point and the verdict', () => {
    const scenario = parseScenario(cdmaInput);
    const result = diagnose(parsePoints(cdmaInput.data), scenario);
    expect(toCsv(result).trim().split('\n')).toHaveLength(6);
    const json = JSON.parse(toJson(result, cdmaInput, scenario));
    expect(json.verdict).toBe('incompatible');
    expect(json.scenario.codes).toHaveLength(4);
    expect(json.points).toHaveLength(5);
  });

  it('twelve users are checked fast enough to type', () => {
    const rng = new Rng(1);
    const codes = Array.from({ length: 12 }, () => Array.from({ length: 31 }, () => rng.bit()));
    const input: CheckInput = {
      ...cdmaInput,
      codes: codes.map((c) => c.join(' ')).join('\n'),
      amplitudes: '1 1 2 1 1 3 1 1 1 2 1 1',
      detector: 'mmse',
      data: Array.from({ length: 15 }, (_, i) => `${i} 100 10000`).join('\n'),
    };
    const start = performance.now();
    diagnose(parsePoints(input.data), parseScenario(input));
    const elapsed = performance.now() - start;
    console.log(`12 users, 15 points: ${elapsed.toFixed(0)} ms`);
    expect(elapsed).toBeLessThan(2000);
  });
});
