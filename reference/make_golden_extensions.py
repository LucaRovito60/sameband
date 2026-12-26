"""Writes tests/golden/extensions.json: narrowband jammer and delayed users.

Independent of the TypeScript core on purpose. Delayed users are handled by
building the chip stream of three consecutive bits and cutting out the interval
of user 1, for every combination of bits. The jammer is averaged over its phase
with a plain Riemann sum.

Run with `npm run golden`.
"""

from __future__ import annotations

import itertools
import math

import numpy as np

import mud_reference as ref
from make_golden import SEED, write


def delayed_ber(codes, amplitudes, delays, sigma):
    """Exact matched-filter BER of user 0. codes is N x K, delays[0] = 0."""
    n_chips, n_users = codes.shape
    total = 0.0
    count = 0
    for bits in itertools.product([-1, 1], repeat=2 * (n_users - 1)):
        window = codes[:, 0] * amplitudes[0]
        for k in range(1, n_users):
            previous, current = bits[2 * (k - 1) : 2 * k]
            stream = np.concatenate([previous * codes[:, k], current * codes[:, k]])
            start = n_chips - delays[k]
            window = window + amplitudes[k] * stream[start : start + n_chips]
        total += ref.q_function(float(codes[:, 0] @ window) / sigma)
        count += 1
    return total / count


def jammed_ber(code, power, frequency, sigma, phases=20_000):
    """Exact matched-filter BER of a lone unit-amplitude user under a tone of random phase."""
    n_chips = len(code)
    i = np.arange(n_chips)
    total = 0.0
    for theta in 2 * math.pi * np.arange(phases) / phases:
        tone = math.sqrt(2 * power) * np.cos(2 * math.pi * frequency * i / n_chips + theta)
        total += ref.q_function((1 + float(code @ tone)) / sigma)
    return total / phases


def main():
    rng = np.random.default_rng(SEED + 1)
    delayed = []
    for n_chips, amplitudes, delays in [
        (8, [1, 1], [0, 1]),
        (15, [1, 3], [0, 7]),
        (31, [1, 2, 0.5], [0, 30, 4]),
    ]:
        codes = ref.random_codes(n_chips, len(amplitudes), rng)
        for ebn0_db in (0, 6, 10):
            sigma = ref.sigma_from_ebn0_db(ebn0_db)
            delayed.append(
                {
                    "chips": np.sign(codes).astype(int).tolist(),
                    "amplitudes": amplitudes,
                    "delays": delays,
                    "ebN0Db": ebn0_db,
                    "ber": delayed_ber(codes, amplitudes, delays, sigma),
                }
            )
    jammed = []
    for n_chips, jsr_db, frequency in [(7, 0, 0), (15, 10, 2.5), (31, 20, 9)]:
        code = ref.random_codes(n_chips, 1, rng)[:, 0]
        for ebn0_db in (0, 7, 12):
            jammed.append(
                {
                    "chips": np.sign(code).astype(int).tolist(),
                    "jammerDb": jsr_db,
                    "frequency": frequency,
                    "ebN0Db": ebn0_db,
                    "ber": jammed_ber(
                        code,
                        10 ** (jsr_db / 10) / n_chips,
                        frequency,
                        ref.sigma_from_ebn0_db(ebn0_db),
                    ),
                }
            )
    write("extensions.json", {"delayed": delayed, "jammed": jammed})


if __name__ == "__main__":
    main()
