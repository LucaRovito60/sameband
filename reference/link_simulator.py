"""A symbol-level link simulator, with mistakes that can be switched on.

It plays the part of a user's own simulator: it sends bits, adds noise, decides
and counts. It contains no error-rate formula and knows nothing about the
checker, so that the checker is not tested against its own model.
"""

from __future__ import annotations

import math

import numpy as np

import mud_reference as ref

BITS_PER_SYMBOL = {"bpsk": 1, "qpsk": 2, "qam16": 4}
# Gray map of one 4-level rail: first bit is the sign, second bit is the ring.
LEVELS = {(0, 0): -3, (0, 1): -1, (1, 1): 1, (1, 0): 3}


def modulate(modulation, bits):
    """Unit-energy symbols, one per row of bits."""
    if modulation == "bpsk":
        return (2.0 * bits[:, 0] - 1) + 0j
    if modulation == "qpsk":
        return ((2 * bits[:, 0] - 1) + 1j * (2 * bits[:, 1] - 1)) / math.sqrt(2)
    table = np.array([[LEVELS[0, 0], LEVELS[0, 1]], [LEVELS[1, 0], LEVELS[1, 1]]])
    rail = lambda a, b: table[bits[:, a], bits[:, b]]
    return (rail(0, 1) + 1j * rail(2, 3)) / math.sqrt(10)


def demodulate(modulation, received):
    if modulation == "bpsk":
        return (received.real > 0).astype(int)[:, None]
    if modulation == "qpsk":
        return np.stack([received.real > 0, received.imag > 0], axis=1).astype(int)
    columns = []
    for x in (received.real * math.sqrt(10), received.imag * math.sqrt(10)):
        columns += [x > 0, np.abs(x) < 2]
    return np.stack(columns, axis=1).astype(int)


def rayleigh_gains(n_symbols, rng):
    """One complex Gaussian gain per symbol, of mean power 1."""
    return (rng.normal(size=n_symbols) + 1j * rng.normal(size=n_symbols)) / math.sqrt(2)


def natural_mapping_block(modulation, ebn0_db, n_symbols, rng, fading=False):
    """Points numbered in binary order, decided by minimum distance. Returns (errors, bits)."""
    k = BITS_PER_SYMBOL[modulation]
    if modulation == "qpsk":
        points = np.exp(1j * np.pi / 2 * np.arange(4))
    else:
        points = np.array([complex(i, q) for i in (-3, -1, 1, 3) for q in (-3, -1, 1, 3)])
        points /= math.sqrt(10)
    sent = rng.integers(0, len(points), size=n_symbols)
    scale = math.sqrt(1 / (2 * k * 10 ** (ebn0_db / 10)))
    noise = rng.normal(size=n_symbols) + 1j * rng.normal(size=n_symbols)
    received = points[sent] + scale * noise
    if fading:
        gains = rayleigh_gains(n_symbols, rng)
        received = (gains * points[sent] + scale * noise) / gains
    decided = np.abs(received[:, None] - points[None]).argmin(axis=1)
    return sum(int(bin(x).count("1")) for x in (sent ^ decided).tolist()), k * n_symbols


def awgn_block(modulation, ebn0_db, n_symbols, rng, fault=None, fading=False):
    """Returns (errors, trials) of one block. With fading, the receiver knows every gain."""
    k = BITS_PER_SYMBOL[modulation]
    bits = rng.integers(0, 2, size=(n_symbols, k))
    ebn0 = 10 ** (ebn0_db / 10)
    esn0 = ebn0 if fault == "es-n0" else k * ebn0
    per_dimension = 1 / (2 * esn0)
    if fault == "noise-double":  # N0 instead of N0/2 on each axis
        per_dimension = 1 / esn0
    if fault == "noise-half":  # the 1/sqrt(2) applied twice
        per_dimension = 1 / (4 * esn0)
    noise = rng.normal(size=n_symbols) + 1j * rng.normal(size=n_symbols)
    received = modulate(modulation, bits) + math.sqrt(per_dimension) * noise
    if fading and fault != "no-fading":
        gains = rayleigh_gains(n_symbols, rng)
        received = modulate(modulation, bits) + math.sqrt(per_dimension) * noise / gains
    wrong = demodulate(modulation, received) != bits
    if fault == "symbol-errors":
        return int(wrong.any(axis=1).sum()), n_symbols
    return int(wrong.sum()), wrong.size


def cdma_block(chips, amplitudes, user, detector, ebn0_db, n_bits, rng, fault=None):
    """chips is N x K with entries +-1. Returns (errors, bits) of one user."""
    n_chips, n_users = chips.shape
    codes = chips / math.sqrt(n_chips)
    sigma = ref.sigma_from_ebn0_db(ebn0_db, amplitudes[user])
    if fault == "noise-double":
        sigma *= math.sqrt(2)
    if fault == "noise-half":
        sigma /= math.sqrt(2)
    if fault == "per-chip":  # Eb/N0 applied to the energy of one chip
        sigma /= math.sqrt(n_chips)
    if fault == "gain-lost":  # unit-power chips assumed, unit-energy codes sent
        sigma *= math.sqrt(n_chips)
    bits = 2 * rng.integers(0, 2, size=(n_users, n_bits)) - 1
    received = codes @ (np.asarray(amplitudes)[:, None] * bits)
    received = received + sigma * rng.normal(size=received.shape)
    y = codes.T @ received
    r = codes.T @ codes
    if detector == "decorrelator":
        y = np.linalg.solve(r, y)
    elif detector == "mmse":
        y = np.linalg.solve(r + sigma**2 * np.diag(1 / np.asarray(amplitudes) ** 2), y)
    decisions = np.where(y[user] >= 0, 1, -1)
    return int((decisions != bits[user]).sum()), n_bits


def run(block, ebn0_db_list, target_errors=200, max_trials=400_000):
    """Stops each point at the first block that reaches the target, as most simulators do."""
    points = []
    for ebn0_db in ebn0_db_list:
        errors = trials = 0
        while errors < target_errors and trials < max_trials:
            e, n = block(ebn0_db)
            errors += e
            trials += n
        points.append([ebn0_db, errors, trials])
    return points
