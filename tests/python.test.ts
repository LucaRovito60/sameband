/**
 * The Python programs that the page writes. `npm run scripts` runs them and
 * stores what they print; without Python, the tests check that the programs
 * have not changed since, and that the stored counts pass the checker.
 */
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { diagnose } from '../src/core/checker/diagnose';
import {
  EMPTY_INPUT,
  parseCodes,
  parsePoints,
  parseScenario,
  type CheckInput,
} from '../src/lib/checker';
import { EXAMPLES } from '../src/lib/checkerExamples';
import { pythonScript } from '../src/lib/pythonScript';

const cdma = { ...EMPTY_INPUT, ...EXAMPLES.find((e) => e.input.kind === 'cdma')!.input };
const cases: Record<string, CheckInput> = {};
for (const kind of ['bpsk', 'qpsk', 'qam16'] as const) {
  for (const channel of ['awgn', 'rayleigh'] as const) {
    cases[`${kind} ${channel}`] = { ...EMPTY_INPUT, kind, channel };
  }
}
for (const detector of ['mf', 'decorrelator', 'mmse'] as const) {
  cases[`cdma ${detector}`] = { ...cdma, detector };
}

const file = new URL('./golden/python-scripts.json', import.meta.url);
const python = process.env.SAMEBAND_PYTHON;
type Stored = Record<string, { sha256: string; output: string }>;
const stored: Stored = python ? {} : JSON.parse(readFileSync(file, 'utf8'));

describe('Python programs written by the page', () => {
  for (const [name, input] of Object.entries(cases)) {
    it(name, { timeout: 60_000 }, () => {
      const scenario = parseScenario(input);
      const script = pythonScript({
        scenario,
        codes: input.kind === 'cdma' ? parseCodes(input.codes, input.layout) : [],
        ebN0Db: [0, 3, 6, 9],
        targetErrors: 400,
      });
      const sha256 = createHash('sha256').update(script).digest('hex');
      if (python) {
        const output = execFileSync(python, ['-c', script], { encoding: 'utf8' });
        stored[name] = { sha256, output };
        writeFileSync(file, JSON.stringify(stored, null, 2) + '\n');
      }
      expect(stored[name].sha256, 'run `npm run scripts` after changing a program').toBe(sha256);

      // Pasted back as printed, comments included.
      const { output } = stored[name];
      const result = diagnose(parsePoints(output), scenario);
      expect(result.verdict).not.toBe('incompatible');
      const theory = [...output.matchAll(/theory (\S+)/g)].map((m) => Number(m[1]));
      expect(theory).toHaveLength(4);
      result.points.forEach((p, i) => expect(theory[i] / p.expected).toBeCloseTo(1, 5));
      console.log(`${name}: ${result.verdict}, p = ${result.p.toFixed(2)}`);
    });
  }
});
