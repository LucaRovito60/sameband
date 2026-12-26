import { BITS_PER_SYMBOL, type Modulation, type Scenario } from '../core/checker/scenarios';

export interface ScriptPlan {
  scenario: Scenario;
  /** Chips as pasted, one row per user; only for CDMA. */
  codes: number[][];
  ebN0Db: number[];
  /** Each point stops at the first block that reaches this many errors. */
  targetErrors: number;
}

/** Limit of bits per point, written in the program. */
export const MAX_SCRIPT_BITS = 20_000_000;

const NAMES: Record<Modulation, string> = {
  bpsk: 'BPSK',
  qpsk: 'QPSK, Gray mapping',
  qam16: '16-QAM, Gray mapping',
};
const DETECTOR_NAMES = { mf: 'matched filter', decorrelator: 'decorrelator', mmse: 'MMSE' };

const list = (values: readonly number[]) => `[${values.join(', ')}]`;

const head = (title: string, { ebN0Db, targetErrors }: ScriptPlan) => `"""${title}.

Counts bit errors and compares them with the exact error rate. Needs only NumPy.
Paste the printed lines into https://lucarovito60.github.io/sameband/#check
"""
import math

import numpy as np

EBN0_DB = ${list(ebN0Db)}
TARGET_ERRORS = ${targetErrors}  # each point stops after the block that reaches it
MAX_BITS = 20_000_000
rng = np.random.default_rng(1)


def q_function(x):
    return 0.5 * math.erfc(x / math.sqrt(2))
`;

const TAIL = `

for ebn0_db in EBN0_DB:
    errors = bits = 0
    while errors < TARGET_ERRORS and bits < MAX_BITS:
        new_errors, new_bits = simulate(ebn0_db)
        errors += new_errors
        bits += new_bits
    print(f"{ebn0_db} {errors} {bits}  # measured {errors / bits:.3e}, theory {theory(ebn0_db):.6e}")
`;

const MODEM: Record<Modulation, string> = {
  bpsk: `
def modulate(bits):
    """One bit per symbol: 0 becomes +1, 1 becomes -1. Energy per symbol: 1."""
    return 1.0 - 2 * bits[:, 0] + 0j


def demodulate(z):
    return (z.real < 0)[:, None]
`,
  qpsk: `
def modulate(bits):
    """Two bits per symbol, one on each axis. Energy per symbol: 1."""
    return ((1 - 2 * bits[:, 0]) + 1j * (1 - 2 * bits[:, 1])) / math.sqrt(2)


def demodulate(z):
    return np.stack([z.real < 0, z.imag < 0], axis=1)
`,
  qam16: `
# Two bits per axis. In Gray order 00, 01, 11, 10 are -3, -1, +1, +3,
# so neighbouring levels differ in one bit.
LEVEL = np.array([-3, -1, 3, 1])  # index = 2 * first bit + second bit


def modulate(bits):
    """Four bits per symbol. The mean energy of the levels is 10, so divide by sqrt(10)."""
    i = LEVEL[2 * bits[:, 0] + bits[:, 1]]
    q = LEVEL[2 * bits[:, 2] + bits[:, 3]]
    return (i + 1j * q) / math.sqrt(10)


def demodulate(z):
    i, q = z.real * math.sqrt(10), z.imag * math.sqrt(10)
    return np.stack([i > 0, abs(i) < 2, q > 0, abs(q) < 2], axis=1)
`,
};

/** Each term is weight * Q(sqrt(c * Eb/N0)). */
const TERMS: Record<Modulation, string> = {
  bpsk: '[(1, 2)]',
  qpsk: '[(1, 2)]',
  qam16: '[(3 / 4, 0.8), (2 / 4, 7.2), (-1 / 4, 20)]',
};

function linkScript(kind: Modulation, faded: boolean, plan: ScriptPlan): string {
  const k = BITS_PER_SYMBOL[kind];
  const title = `${NAMES[kind]}, over ${faded ? 'Rayleigh fading that changes at every symbol' : 'white Gaussian noise'}`;
  const receive = faded
    ? `    # A random complex gain for each symbol, of mean power 1: hence the 1/sqrt(2).
    gain = (rng.normal(size=n) + 1j * rng.normal(size=n)) / math.sqrt(2)
    received = gain * modulate(bits) + noise
    decided = demodulate(received / gain)  # the receiver knows the gain`
    : `    decided = demodulate(modulate(bits) + noise)`;
  const theory = faded
    ? `def theory(ebn0_db):
    """The average of Q(sqrt(c * g)) when g is exponential with mean Eb/N0."""
    ebn0 = 10 ** (ebn0_db / 10)
    average = lambda c: 0.5 * (1 - math.sqrt(c * ebn0 / (2 + c * ebn0)))
    return sum(weight * average(c) for weight, c in TERMS)`
    : `def theory(ebn0_db):
    ebn0 = 10 ** (ebn0_db / 10)
    return sum(weight * q_function(math.sqrt(c * ebn0)) for weight, c in TERMS)`;
  return `${head(title, plan)}
${MODEM[kind]}

def simulate(ebn0_db, n=50_000):
    """Sends n symbols. Returns (bit errors, bits)."""
    bits = rng.integers(0, 2, size=(n, ${k}))
    # A symbol of energy 1 carries ${k} bit${k > 1 ? 's' : ''}, so Eb = 1/${k} and N0 = Eb / (Eb/N0).
    n0 = (1 / ${k}) / 10 ** (ebn0_db / 10)
    # The noise has variance N0/2 on each axis.
    noise = math.sqrt(n0 / 2) * (rng.normal(size=n) + 1j * rng.normal(size=n))
${receive}
    return int((decided != bits).sum()), bits.size


# The error rate is a sum of weight * Q(sqrt(c * Eb/N0)), with (weight, c):
TERMS = ${TERMS[kind]}


${theory}
${TAIL}`;
}

function cdmaScript(scenario: Extract<Scenario, { kind: 'cdma' }>, plan: ScriptPlan): string {
  const { amplitudes, user, detector } = scenario;
  const matrix = {
    mf: 'np.eye(len(A))  # matched filter: ignores the other users',
    decorrelator: 'np.linalg.inv(R)  # decorrelator: removes all the interference',
    mmse: 'np.linalg.inv(R + sigma**2 * np.diag(1 / A**2))  # MMSE: between the other two',
  }[detector];
  const title = `Synchronous CDMA with ${amplitudes.length} users, BPSK, ${DETECTOR_NAMES[detector]}`;
  return `${head(title, plan)}

# One row per user, one column per chip.
CODES = np.array([
${plan.codes.map((code) => `    ${list(code)},`).join('\n')}
], dtype=float)
A = np.array(${list(amplitudes)}, dtype=float)  # received amplitudes, linear
USER = ${user}  # whose errors are counted, from 0

S = (CODES / np.linalg.norm(CODES, axis=1, keepdims=True)).T  # one unit-energy code per column
R = S.T @ S  # correlations between the codes


def noise_level(ebn0_db):
    """sigma for the user counted: Eb = A^2, and the variance on each chip is N0/2."""
    return A[USER] / math.sqrt(2 * 10 ** (ebn0_db / 10))


def detector(sigma):
    return ${matrix}


def simulate(ebn0_db, n=50_000):
    """Sends n bits per user at the same time. Returns (bit errors, bits) of one user."""
    sigma = noise_level(ebn0_db)
    b = 2 * rng.integers(0, 2, size=(len(A), n)) - 1
    r = S @ (A[:, None] * b) + sigma * rng.normal(size=(len(S), n))  # what the antenna gets
    y = S.T @ r  # one matched filter per user
    z = detector(sigma)[USER] @ y
    return int((np.sign(z) != b[USER]).sum()), n


def theory(ebn0_db):
    """The average of Q(.) over every combination of the bits of the other users."""
    sigma = noise_level(ebn0_db)
    m = detector(sigma)[USER]
    spread = sigma * math.sqrt(m @ R @ m)
    K = len(A)
    total = 0.0
    for case in range(2 ** (K - 1)):
        b = np.ones(K)
        others = [k for k in range(K) if k != USER]
        for i, k in enumerate(others):
            b[k] = 1 - 2 * (case >> i & 1)
        total += q_function(m @ R @ (A * b) / spread)
    return total / 2 ** (K - 1)
${TAIL}`;
}

/** A complete program that simulates the scenario correctly and prints counts to paste back. */
export function pythonScript(plan: ScriptPlan): string {
  const { scenario } = plan;
  return scenario.kind === 'cdma'
    ? cdmaScript(scenario, plan)
    : linkScript(scenario.kind, scenario.channel === 'rayleigh', plan);
}
