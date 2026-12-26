"""Writes tests/golden/checker.json for the BER checker.

- curves: 16-QAM and symbol error rates by summing the probability of every
  decision region, not from the closed form used in TypeScript;
- binomial tails and Fisher's combination in 60-digit decimal arithmetic;
- simulated curves, correct and with one mistake each, from link_simulator.py.

Run with `npm run golden`.
"""

from __future__ import annotations

import itertools
import math
from decimal import Decimal, getcontext

import numpy as np

import link_simulator as sim
import mud_reference as ref
from make_golden import SEED, write

getcontext().prec = 60


def awgn_rates(modulation, ebn0_db):
    """(bit error rate, symbol error rate), from the probability of each decision region."""
    k = sim.BITS_PER_SYMBOL[modulation]
    levels = {(0,): -1, (1,): 1} if k < 4 else sim.LEVELS
    energy = {1: 1, 2: 2, 4: 10}[k]
    sigma = math.sqrt(energy / (2 * k * 10 ** (ebn0_db / 10)))
    points = sorted(levels.items(), key=lambda item: item[1])
    bit_errors = wrong = 0.0
    for sent_bits, sent in points:
        for got_bits, got in points:
            if got == sent:
                continue
            # Tail areas away from the sent level, so that nothing cancels.
            near, far = abs(got - sent) - 1, abs(got - sent) + 1
            p = ref.q_function(near / sigma)
            if abs(got) != max(levels.values()):
                p -= ref.q_function(far / sigma)
            p /= len(points)
            wrong += p
            bit_errors += p * sum(a != b for a, b in zip(sent_bits, got_bits))
    ser = wrong if k == 1 else wrong * (2 - wrong)
    return bit_errors / len(points[0][0]), ser


def natural_rate(modulation, ebn0_db):
    """Bit error rate with points numbered in binary order, summed over decision regions."""
    k = sim.BITS_PER_SYMBOL[modulation]
    ebn0 = 10 ** (ebn0_db / 10)
    differ = lambda a, b: bin(a ^ b).count("1")
    if modulation == "qpsk":
        q = ref.q_function(math.sqrt(2 * ebn0))
        turn = [0, q * (1 - q), q * q, q * (1 - q)]  # quarter turns from the sent point
        return sum(differ(s, (s + t) % 4) * turn[t] for s in range(4) for t in range(4)) / 4 / k
    sigma = math.sqrt(10 / (2 * k * ebn0))
    total = 0.0
    for sent in range(4):
        for got in range(4):
            if got == sent:
                continue
            distance = 2 * abs(got - sent)
            p = ref.q_function((distance - 1) / sigma)
            if got not in (0, 3):
                p -= ref.q_function((distance + 1) / sigma)
            total += p * differ(sent, got)
    return total / 4 / 2


def symbol_moments(modulation, mapping, ebn0):
    """Mean and mean square of the wrong bits in a symbol, and the chance that any is wrong.

    Sums over every pair of sent and decided points. ebn0 is linear.
    """
    k = sim.BITS_PER_SYMBOL[modulation]
    differ = lambda a, b: bin(a ^ b).count("1")
    if modulation == "qam16":
        sigma = math.sqrt(10 / (2 * k * ebn0))
        labels = {"gray": [0, 1, 3, 2], "natural": [0, 1, 2, 3]}[mapping]
        go = np.zeros((4, 4))
        for i in range(4):
            for j in range(4):
                if i != j:
                    d = 2 * abs(i - j)
                    go[i, j] = ref.q_function((d - 1) / sigma)
                    if j not in (0, 3):
                        go[i, j] -= ref.q_function((d + 1) / sigma)
            go[i, i] = 1 - go[i].sum()
        wrong = [[differ(labels[i], labels[j]) for j in range(4)] for i in range(4)]
        cases = [
            (go[i, j] * go[m, n] / 16, wrong[i][j] + wrong[m][n])
            for i in range(4) for j in range(4) for m in range(4) for n in range(4)
        ]
    else:
        q = ref.q_function(math.sqrt(2 * ebn0))
        if modulation == "bpsk":
            cases = [(q, 1)]
        else:
            turn = [(1 - q) ** 2, q * (1 - q), q * q, q * (1 - q)]
            labels = {"gray": [0, 1, 3, 2], "natural": [0, 1, 2, 3]}[mapping]
            cases = [
                (turn[t] / 4, differ(labels[s], labels[(s + t) % 4]))
                for s in range(4) for t in range(4)
            ]
    return np.array([
        sum(p * n for p, n in cases),
        sum(p * n * n for p, n in cases),
        sum(p for p, n in cases if n > 0),
    ])


def rayleigh_rates(modulation, mapping, ebn0_db):
    """Average over an exponential Eb/N0, by the trapezoidal rule in its logarithm."""
    mean = 10 ** (ebn0_db / 10)
    step = 0.05
    total = np.zeros(3)
    for x in np.arange(-45, 5, step):
        g = math.exp(x)
        total += step * g * math.exp(-g) * symbol_moments(modulation, mapping, mean * g)
    k = sim.BITS_PER_SYMBOL[modulation]
    wrong, square, ser = total
    p = wrong / k
    return {"ber": p, "ser": ser, "spread": (square - wrong**2) / (k * p * (1 - p))}


def cdma_rate(chips, amplitudes, user, detector, ebn0_db):
    codes = chips / math.sqrt(chips.shape[0])
    r = codes.T @ codes
    a = np.asarray(amplitudes, dtype=float)
    sigma = ref.sigma_from_ebn0_db(ebn0_db, a[user])
    m = {
        "mf": np.eye(len(a)),
        "decorrelator": np.linalg.inv(r),
        "mmse": np.linalg.inv(r + sigma**2 * np.diag(1 / a**2)),
    }[detector][user]
    noise = sigma * math.sqrt(m @ r @ m)
    total = 0.0
    for others in itertools.product([-1, 1], repeat=len(a) - 1):
        b = np.insert(np.array(others, dtype=float), user, 1.0)
        total += ref.q_function(float(m @ r @ (a * b)) / noise)
    return total / 2 ** (len(a) - 1)


def tails(errors, trials, p):
    """P(X <= errors) and P(X >= errors), X binomial, by exact summation of the lower side."""
    p = Decimal(p)
    term = (1 - p) ** trials
    below = Decimal(0)
    for i in range(errors):
        below += term
        term = term * (trials - i) / (i + 1) * p / (1 - p)
    at = term
    lower = below + at
    upper = at
    i = errors
    while i < trials:
        term = term * (trials - i) / (i + 1) * p / (1 - p)
        upper += term
        i += 1
        if term < upper * Decimal("1e-40"):
            break
    return float(lower), float(upper)


def fisher(p_values):
    """Chance that the product of k uniform numbers is at most the product given."""
    product = Decimal(1)
    for p in p_values:
        product *= Decimal(p)
    x = -product.ln()
    term = total = Decimal(1)
    for j in range(1, len(p_values)):
        term = term * x / j
        total += term
    return float(product * total)


def main():
    rng = np.random.default_rng(SEED + 2)
    awgn = []
    for modulation in ("bpsk", "qpsk", "qam16"):
        for ebn0_db in (-8, -3, 0, 2.5, 6, 9, 12, 14):
            ber, ser = awgn_rates(modulation, ebn0_db)
            awgn.append({"modulation": modulation, "ebN0Db": ebn0_db, "ber": ber, "ser": ser})

    random_chips = lambda n, k: np.rint(ref.random_codes(n, k, rng) * math.sqrt(n)).astype(int)
    setups = [
        (random_chips(15, 4), [1.0, 2.0, 4.0, 10.0], 0),
        (random_chips(15, 4), [1.0, 2.0, 4.0, 10.0], 2),
        (random_chips(31, 6), [1.0, 1.0, 3.0, 0.5, 2.0, 1.0], 3),
    ]
    cdma = [
        {
            "chips": chips.tolist(), "amplitudes": a, "user": user, "detector": detector,
            "ebN0Db": db, "ber": cdma_rate(chips, a, user, detector, db),
        }
        for chips, a, user in setups
        for detector in ("mf", "decorrelator", "mmse")
        for db in (0, 5, 9)
    ]

    binomial = []
    for errors, trials, p in [
        (0, 10, 0.3), (10, 10, 0.3), (3, 10, 0.3), (1, 1, 0.5), (0, 100_000, 1e-5),
        (100, 1_000_000, 1e-4), (140, 1_000_000, 1e-4), (61, 1_000_000, 1e-4),
        (786, 10_000, 0.0786), (900, 10_000, 0.0786), (5, 2_000_000_000, 1e-9),
        (4000, 40_000, 0.1), (4300, 40_000, 0.1), (25, 1000, 1e-6), (499, 1000, 0.5),
    ]:
        lower, upper = tails(errors, trials, p)
        binomial.append({"errors": errors, "trials": trials, "p": p, "lower": lower, "upper": upper})
    combined = [
        {"p": p, "combined": fisher(p)}
        for p in ([0.03], [0.5, 0.5], [0.01, 0.2, 0.9], [1.0, 1.0], [1e-30, 0.4], [0.3] * 12)
    ]

    simulated = []
    for modulation, grid, faults in [
        ("bpsk", range(0, 9, 2), [None, "noise-double", "noise-half"]),
        ("qpsk", range(0, 9, 2), [None, "es-n0", "noise-double", "noise-half", "symbol-errors"]),
        ("qam16", range(0, 11, 2), [None, "es-n0", "noise-double", "noise-half", "symbol-errors"]),
    ]:
        for fault in faults:
            for _ in range(20):
                block = lambda db: sim.awgn_block(modulation, db, 10_000, rng, fault)
                simulated.append({"modulation": modulation, "fault": fault, "points": sim.run(block, grid)})
    chips, amplitudes, user = setups[0]
    for detector in ("mf", "decorrelator", "mmse"):
        for fault in (None, "noise-double", "noise-half", "per-chip", "gain-lost"):
            for _ in range(10):
                block = lambda db: sim.cdma_block(chips, amplitudes, user, detector, db, 10_000, rng, fault)
                simulated.append({"detector": detector, "fault": fault, "points": sim.run(block, range(0, 9, 2))})

    # A generator of their own, so that the curves above keep their values.
    rng = np.random.default_rng(SEED + 3)
    natural = []
    for modulation, grid in (("qpsk", range(0, 9, 2)), ("qam16", range(0, 11, 2))):
        for ebn0_db in (-8, 0, 6, 12):
            natural.append({
                "modulation": modulation, "ebN0Db": ebn0_db, "ber": natural_rate(modulation, ebn0_db),
            })
        for _ in range(20):
            block = lambda db: sim.natural_mapping_block(modulation, db, 10_000, rng)
            simulated.append({
                "modulation": modulation, "fault": "natural-mapping", "points": sim.run(block, grid),
            })

    rng = np.random.default_rng(SEED + 4)
    rayleigh = [
        {"modulation": m, "mapping": mapping, "ebN0Db": db, **rayleigh_rates(m, mapping, db)}
        for m, mapping in [
            ("bpsk", "gray"), ("qpsk", "gray"), ("qpsk", "natural"),
            ("qam16", "gray"), ("qam16", "natural"),
        ]
        for db in (-10, 0, 10, 20, 35, 60)
    ]
    faded = []
    common = [None, "no-fading", "noise-double", "noise-half"]
    more = common + ["es-n0", "symbol-errors", "natural-mapping"]
    for modulation, faults in (("bpsk", common), ("qpsk", more), ("qam16", more)):
        for fault in faults:
            for _ in range(20):
                if fault == "natural-mapping":
                    block = lambda db: sim.natural_mapping_block(modulation, db, 10_000, rng, True)
                else:
                    block = lambda db: sim.awgn_block(modulation, db, 10_000, rng, fault, True)
                faded.append({
                    "modulation": modulation, "channel": "rayleigh", "fault": fault,
                    "points": sim.run(block, range(0, 13, 3)),
                })

    write("checker.json", {
        "rayleigh": rayleigh,
        "awgn": awgn, "natural": natural, "cdma": cdma, "binomial": binomial, "fisher": combined,
        "setup": {"chips": chips.tolist(), "amplitudes": amplitudes, "user": user},
    })
    write_compact(simulated, "checker-simulated.json")
    write_compact(faded, "checker-simulated-fading.json")


def write_compact(simulated, name):
    import json

    from make_golden import OUT

    lines = ",\n".join(json.dumps(s, separators=(",", ":")) for s in simulated)
    (OUT / name).write_text(f"[\n{lines}\n]\n")
    print("wrote", OUT / name)


if __name__ == "__main__":
    main()
