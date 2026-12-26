import type { Diagnosis, Point } from '../core/checker/diagnose';
import type { CauseId, Modulation, Scenario } from '../core/checker/scenarios';
import type { LinearKind } from '../core/detectors';
import { fromRows } from '../core/matrix';

/** What is written in the form, as text: it may not be valid yet. */
export interface CheckInput {
  kind: Modulation | 'cdma';
  /** Ignored for CDMA. */
  channel: 'awgn' | 'rayleigh';
  data: string;
  codes: string;
  /** Whether each code is a row or a column of the pasted matrix. */
  layout: 'rows' | 'columns';
  amplitudes: string;
  /** Counted from 1, as on screen. */
  user: number;
  detector: LinearKind;
}

export interface Example {
  name: string;
  input: Partial<CheckInput>;
}

export const EMPTY_INPUT: CheckInput = {
  kind: 'qpsk',
  channel: 'awgn',
  data: '',
  codes: '',
  layout: 'rows',
  amplitudes: '',
  user: 1,
  detector: 'mf',
};

export const MAX_POINTS = 200;
/** The exact error rate averages over 2^(K-1) combinations of interfering bits. */
export const MAX_CHECK_USERS = 12;
export const MAX_CHIPS = 1024;

/** A problem in the input, worded for the person who typed it. */
export class InputError extends Error {}

/**
 * Splits a line into cells. With tabs or semicolons a comma inside a cell is a
 * decimal comma, as in files saved by a spreadsheet in many languages.
 */
function cells(line: string): string[] {
  const strong = /[\t;]/.test(line);
  return line
    .trim()
    .split(strong ? /\s*[\t;]\s*/ : /[\s,]+/)
    .filter((cell) => cell !== '')
    .map((cell) => (strong ? cell.replace(',', '.') : cell).replace(/^"(.*)"$/, '$1'));
}

export function parsePoints(text: string): Point[] {
  const points: Point[] = [];
  const lines = text.split(/\r\n|\r|\n/);
  let seen = 0;
  lines.forEach((line, i) => {
    const row = cells(line.replace(/[#%].*/, ''));
    if (row.length === 0) return;
    seen++;
    const numbers = row.map(Number);
    if (seen === 1 && numbers.every(Number.isNaN)) return; // header
    const where = `Line ${i + 1}`;
    if (row.length !== 3 || !numbers.every(Number.isFinite)) {
      throw new InputError(`${where}: write three numbers, Eb/N0 in dB, errors and bits.`);
    }
    const [ebN0Db, errors, bits] = numbers;
    if (!Number.isInteger(errors) || errors < 0) {
      throw new InputError(
        `${where}: errors must be a count, a whole number. A rate alone does not say how reliable it is.`,
      );
    }
    if (!Number.isSafeInteger(bits) || bits < 1) {
      throw new InputError(`${where}: bits must be a whole number, at least 1.`);
    }
    if (errors > bits) throw new InputError(`${where}: there are more errors than bits.`);
    if (Math.abs(ebN0Db) > 60) {
      throw new InputError(`${where}: Eb/N0 must be in dB, between −60 and 60.`);
    }
    points.push({ ebN0Db, errors, bits });
  });
  if (points.length === 0) throw new InputError('Paste at least one point to check.');
  if (points.length > MAX_POINTS) throw new InputError(`Use at most ${MAX_POINTS} points.`);
  return points;
}

/** Rows of numbers. Brackets and semicolons of a MATLAB or NumPy matrix are accepted. */
function parseMatrix(text: string): number[][] {
  const rows = text
    .replace(/\][\s,]*\[/g, '\n')
    .replace(/[[\]]/g, ' ')
    .split(/[\r\n;]+/)
    .map((row) => row.split(/[\s,]+/).filter((cell) => cell !== ''))
    .filter((row) => row.length > 0)
    .map((row) => row.map(Number));
  if (rows.length === 0) throw new InputError('Paste the matrix of the spreading codes.');
  if (!rows.flat().every(Number.isFinite)) {
    throw new InputError('Codes: the matrix contains something that is not a real number.');
  }
  if (rows.some((row) => row.length !== rows[0].length)) {
    throw new InputError('Codes: the rows have different lengths.');
  }
  return rows;
}

/** One list of chips per user, as written, with 0 and 1 turned into +1 and -1. */
export function parseCodes(text: string, layout: CheckInput['layout']): number[][] {
  let codes = parseMatrix(text);
  if (layout === 'columns') codes = codes[0].map((_, k) => codes.map((row) => row[k]));
  if (codes.flat().every((c) => c === 0 || c === 1)) {
    codes = codes.map((code) => code.map((c) => 1 - 2 * c));
  }
  if (codes.length > MAX_CHECK_USERS) {
    throw new InputError(
      `Codes: ${codes.length} users found, at most ${MAX_CHECK_USERS} are supported. Check whether each code is a row or a column.`,
    );
  }
  if (codes[0].length > MAX_CHIPS) throw new InputError(`Codes: at most ${MAX_CHIPS} chips.`);
  codes.forEach((code, k) => {
    if (code.every((c) => c === 0)) throw new InputError(`Codes: code ${k + 1} is all zeros.`);
  });
  return codes;
}

function parseAmplitudes(text: string, nUsers: number): number[] {
  const values = text
    .replace(/[[\]]/g, ' ')
    .split(/[\s,;]+/)
    .filter((cell) => cell !== '')
    .map(Number);
  if (values.length !== nUsers) {
    throw new InputError(
      `Amplitudes: ${values.length} found, but there are ${nUsers} codes. Write one for each user.`,
    );
  }
  if (!values.every((a) => Number.isFinite(a) && a > 0)) {
    throw new InputError('Amplitudes: use positive numbers, linear and not in dB.');
  }
  return values;
}

export function parseScenario(input: CheckInput): Scenario {
  if (input.kind !== 'cdma') return { kind: input.kind, channel: input.channel };
  const codes = parseCodes(input.codes, input.layout);
  const amplitudes = parseAmplitudes(input.amplitudes, codes.length);
  if (!(Number.isInteger(input.user) && input.user >= 1 && input.user <= codes.length)) {
    throw new InputError(`User: choose a number from 1 to ${codes.length}.`);
  }
  const norms = codes.map((code) => Math.hypot(...code));
  const s = fromRows(codes[0].map((_, i) => codes.map((code, k) => code[i] / norms[k])));
  return { kind: 'cdma', s, amplitudes, user: input.user - 1, detector: input.detector };
}

const KINDS = ['bpsk', 'qpsk', 'qam16', 'cdma'] as const;
const DETECTORS = ['mf', 'decorrelator', 'mmse'] as const;
/** Characters that a URL leaves as they are, so that links stay readable. */
const IN_ROW = '_';
const BETWEEN_ROWS = '*';

/** A link that reproduces the analysis; only `#check` while the input is not valid. */
export function checkToHash(input: CheckInput): string {
  try {
    const params = new URLSearchParams({ m: input.kind });
    const points = parsePoints(input.data);
    params.set(
      'd',
      points.map((p) => [p.ebN0Db, p.errors, p.bits].join(IN_ROW)).join(BETWEEN_ROWS),
    );
    if (input.kind !== 'cdma' && input.channel === 'rayleigh') params.set('ch', 'rayleigh');
    if (input.kind === 'cdma') {
      parseScenario(input);
      const codes = parseCodes(input.codes, input.layout);
      const binary = codes.flat().every((c) => Math.abs(c) === 1);
      params.set(
        's',
        codes
          .map((code) =>
            binary ? code.map((c) => (c > 0 ? '0' : '1')).join('') : code.join(IN_ROW),
          )
          .join(BETWEEN_ROWS),
      );
      if (binary) params.set('chips', 'bits');
      params.set('a', parseAmplitudes(input.amplitudes, codes.length).join(IN_ROW));
      params.set('u', String(input.user));
      params.set('det', input.detector);
    }
    return `#check&${params}`;
  } catch (error) {
    if (error instanceof InputError) return '#check';
    throw error;
  }
}

/** The input written in a link, or null if the link is not to the checker. */
export function checkFromHash(hash: string): Partial<CheckInput> | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (!params.has('check')) return null;
  const table = (key: string) =>
    (params.get(key) ?? '').split(BETWEEN_ROWS).map((row) => row.split(IN_ROW).join(' '));
  const input: Partial<CheckInput> = {};
  const kind = KINDS.find((k) => k === params.get('m'));
  if (!kind || !params.get('d')) return input;
  input.kind = kind;
  input.data = table('d').join('\n');
  if (params.get('ch') === 'rayleigh') input.channel = 'rayleigh';
  if (kind === 'cdma') {
    input.codes = table('s')
      .map((row) =>
        params.has('chips') ? [...row].map((c) => (c === '1' ? '-1' : '1')).join(' ') : row,
      )
      .join('\n');
    input.layout = 'rows';
    input.amplitudes = table('a').join(' ');
    input.user = Number(params.get('u') ?? 1);
    input.detector = DETECTORS.find((d) => d === params.get('det')) ?? 'mf';
  }
  return input;
}

/** Name and advice for each known mistake. */
export function describeCause(id: CauseId, scenario: Scenario): { name: string; look: string } {
  const nChips = scenario.kind === 'cdma' ? scenario.s.rows : 1;
  const bits = scenario.kind === 'qam16' ? 4 : 2;
  switch (id) {
    case 'es-n0':
      return {
        name: 'Eb/N0 used as Es/N0',
        look: `A symbol carries ${bits} bits, so Es/N0 is ${bits} times Eb/N0. Look at where the noise level is computed.`,
      };
    case 'noise-double':
      return {
        name: 'Noise variance twice too large',
        look: 'On each real axis the variance is N0/2. Look for N0 in its place, or for complex noise without the factor 1/√2.',
      };
    case 'noise-half':
      return {
        name: 'Noise variance twice too small',
        look: 'On each real axis the variance is N0/2. Look for the factor 1/2, or 1/√2 on the amplitude, applied twice.',
      };
    case 'symbol-errors':
      return {
        name: 'Symbol errors reported as bit errors',
        look: 'The counts match wrong symbols over symbols sent. Compare bits with bits, and divide by the number of bits.',
      };
    case 'natural-mapping':
      return {
        name: 'Natural binary mapping instead of Gray',
        look: 'Neighbouring points should differ in one bit. If they are numbered 00, 01, 10, 11 in order, some differ in two. This may be a choice and not a mistake.',
      };
    case 'no-fading':
      return {
        name: 'No fading in the simulation',
        look: 'The counts match white noise alone. Check that each symbol is multiplied by its random gain before the noise is added.',
      };
    case 'per-chip':
      return {
        name: 'Eb/N0 applied to a single chip',
        look: `A bit spreads its energy over ${nChips} chips. If the noise is set from the energy of one chip, each bit gets ${nChips} times too much.`,
      };
    case 'gain-lost':
      return {
        name: `Noise ${nChips} times too strong`,
        look: `Codes of energy 1 with noise scaled for chips of power 1, or the opposite. The two must use the same normalization.`,
      };
  }
}

export function toCsv(result: Diagnosis): string {
  const rows = result.points.map((p) =>
    [
      p.ebN0Db,
      p.errors,
      p.bits,
      p.rate,
      p.interval.low,
      p.interval.high,
      p.expected,
      p.p,
      p.verdict,
    ].join(','),
  );
  return [
    'ebn0_db,errors,bits,ber,ber_low95,ber_high95,ber_theory,p_value,verdict',
    ...rows,
    '',
  ].join('\n');
}

export function toJson(result: Diagnosis, input: CheckInput, scenario: Scenario): string {
  const { verdict, p, points, offset, causes } = result;
  return JSON.stringify(
    {
      tool: 'SameBand BER checker',
      falseAlarmLevel: 0.01,
      scenario:
        scenario.kind === 'cdma'
          ? {
              kind: 'cdma',
              codes: parseCodes(input.codes, input.layout),
              amplitudes: scenario.amplitudes,
              user: input.user,
              detector: scenario.detector,
            }
          : scenario,
      verdict,
      pValue: p,
      offsetDb: offset && {
        estimate: offset.db,
        low95: offset.low,
        high95: offset.high,
        fits: offset.fits,
      },
      knownCauses: causes.map((c) => ({
        name: describeCause(c.id, scenario).name,
        shiftDb: c.shiftDb,
        pValue: c.p,
        compatible: c.compatible,
      })),
      points: points.map(({ interval, ...rest }) => ({
        ...rest,
        low95: interval.low,
        high95: interval.high,
      })),
    },
    null,
    2,
  );
}
