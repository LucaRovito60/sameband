"""Reference implementation of synchronous DS-CDMA multiuser detection.

NumPy only. This file is the independent reference for the TypeScript core in
src/core/: the two are written separately and compared through golden files.

Model (notation follows Verdu, "Multiuser Detection", 1998):

    r = S A b + n            received chips, length N
    y = S^T r = R A b + z    matched-filter outputs, length K

    S : N x K matrix, column k is the unit-norm spreading code of user k
    A : diag(A_1 .. A_K), received amplitudes
    b : bits in {-1, +1}
    n : white Gaussian noise, variance sigma^2 per chip
    R = S^T S : K x K cross-correlation matrix,  z ~ N(0, sigma^2 R)

For user k:  Eb/N0 = A_k^2 / (2 sigma^2),  single-user BER = Q(A_k / sigma).

Run `python3 reference/mud_reference.py` for a self-check that compares
Monte Carlo error rates with the closed-form ones.
"""

from __future__ import annotations

import itertools
import math

import numpy as np


# --------------------------------------------------------------------------
# Basics
# --------------------------------------------------------------------------

def q_function(x: float) -> float:
    """Gaussian tail probability Q(x) = P(N(0,1) > x)."""
    return 0.5 * math.erfc(x / math.sqrt(2.0))


def sigma_from_ebn0_db(ebn0_db: float, amplitude: float = 1.0) -> float:
    """Noise standard deviation per chip for a given Eb/N0 of one user.

    Eb = A^2 (unit-norm code), N0 = 2 sigma^2  ->  sigma = A / sqrt(2 Eb/N0).
    """
    ebn0 = 10.0 ** (ebn0_db / 10.0)
    return amplitude / math.sqrt(2.0 * ebn0)


# --------------------------------------------------------------------------
# Spreading codes (columns are unit-norm)
# --------------------------------------------------------------------------

def random_codes(n_chips: int, n_users: int, rng: np.random.Generator) -> np.ndarray:
    """Random binary codes: each chip is +-1/sqrt(N)."""
    chips = rng.integers(0, 2, size=(n_chips, n_users)) * 2 - 1
    return chips / math.sqrt(n_chips)


def walsh_codes(n_chips: int, n_users: int) -> np.ndarray:
    """Walsh-Hadamard codes (N a power of two). Orthogonal: R = I."""
    if n_chips & (n_chips - 1):
        raise ValueError("Walsh codes need N to be a power of two")
    if n_users > n_chips:
        raise ValueError("at most N orthogonal Walsh codes exist")
    h = np.array([[1]])
    while h.shape[0] < n_chips:
        h = np.block([[h, h], [h, -h]])
    return h[:, :n_users] / math.sqrt(n_chips)


def m_sequence(taps: tuple[int, ...], degree: int) -> np.ndarray:
    """Maximal-length sequence in {0,1} from the recurrence
    a[i] = XOR of a[i - t] for t in taps (taps are the exponents of the
    feedback polynomial, e.g. x^5 + x^2 + 1 -> taps (5, 2))."""
    length = 2 ** degree - 1
    a = [1] * degree
    for i in range(degree, length):
        bit = 0
        for t in taps:
            bit ^= a[i - t]
        a.append(bit)
    return np.array(a[:length])


def gold_codes_31(n_users: int) -> np.ndarray:
    """Gold codes of length 31 from the preferred pair
    x^5 + x^2 + 1  and  x^5 + x^4 + x^3 + x^2 + 1.
    The family has 33 codes: the two m-sequences and 31 shifted sums."""
    if n_users > 33:
        raise ValueError("the length-31 Gold family has 33 codes")
    u = m_sequence((5, 2), 5)
    v = m_sequence((5, 4, 3, 2), 5)
    family = [u, v] + [u ^ np.roll(v, s) for s in range(31)]
    chips = 1 - 2 * np.array(family[:n_users]).T      # 0 -> +1, 1 -> -1
    return chips / math.sqrt(31)


def correlation_matrix(codes: np.ndarray) -> np.ndarray:
    return codes.T @ codes


# --------------------------------------------------------------------------
# Channel
# --------------------------------------------------------------------------

def simulate(codes, amplitudes, sigma, n_bits, rng):
    """Returns (bits, y): bits is n_bits x K in {-1,+1}; y the matched-filter
    outputs, n_bits x K."""
    n_chips, n_users = codes.shape
    bits = rng.integers(0, 2, size=(n_bits, n_users)) * 2 - 1
    r = (bits * amplitudes) @ codes.T + sigma * rng.standard_normal((n_bits, n_chips))
    return bits, r @ codes


# --------------------------------------------------------------------------
# Detectors: all take y (n_bits x K) and return decisions in {-1,+1}
# --------------------------------------------------------------------------

def sign(x):
    return np.where(x >= 0, 1, -1)


def detect_matched_filter(y):
    """Conventional single-user detector."""
    return sign(y)


def decorrelator_matrix(r_matrix):
    return np.linalg.inv(r_matrix)


def mmse_matrix(r_matrix, amplitudes, sigma):
    """(R + sigma^2 A^-2)^-1 : linear MMSE detector (sign decision)."""
    return np.linalg.inv(r_matrix + sigma ** 2 * np.diag(1.0 / amplitudes ** 2))


def detect_linear(y, m_matrix):
    """Any linear detector: decisions = sign(M y)."""
    return sign(y @ m_matrix.T)


def detect_sic(y, r_matrix, amplitudes):
    """Successive interference cancellation, strongest user first.
    Detect with the matched filter, rebuild the user's contribution to the
    other outputs (A_k b_k rho_jk) and subtract it."""
    y = y.copy()
    decisions = np.zeros_like(y, dtype=int)
    for k in np.argsort(-amplitudes):
        decisions[:, k] = sign(y[:, k])
        y -= np.outer(amplitudes[k] * decisions[:, k], r_matrix[:, k])
    return decisions


def detect_ml(y, r_matrix, amplitudes):
    """Optimal (jointly maximum-likelihood) detector by exhaustive search:
    maximise  2 b^T A y - b^T A R A b  over the 2^K bit vectors."""
    n_users = len(amplitudes)
    candidates = np.array(list(itertools.product((-1, 1), repeat=n_users)))
    ab = candidates * amplitudes                       # 2^K x K
    quad = np.einsum("ck,kj,cj->c", ab, r_matrix, ab)  # b^T A R A b
    metric = 2.0 * y @ ab.T - quad                     # n_bits x 2^K
    return candidates[np.argmax(metric, axis=1)]


# --------------------------------------------------------------------------
# Closed-form error probabilities
# --------------------------------------------------------------------------

def ber_single_user(amplitude, sigma):
    """Lower reference: the user alone on the channel."""
    return q_function(amplitude / sigma)


def ber_linear(m_matrix, r_matrix, amplitudes, sigma):
    """Exact BER of each user for the linear detector sign(M y).

    Output k is  m_k^T R A b + m_k^T z,  with noise variance
    sigma^2 m_k^T R m_k.  Averaging over the 2^(K-1) interfering bit
    patterns with b_k = +1 gives the error probability.
    Matched filter: M = I.  Decorrelator: M = R^-1.  MMSE: mmse_matrix().
    """
    n_users = len(amplitudes)
    gains = m_matrix @ r_matrix * amplitudes           # row k: m_k^T R A
    out = np.zeros(n_users)
    for k in range(n_users):
        noise_std = sigma * math.sqrt(m_matrix[k] @ r_matrix @ m_matrix[k])
        others = [j for j in range(n_users) if j != k]
        total = 0.0
        for pattern in itertools.product((-1, 1), repeat=n_users - 1):
            mean = gains[k, k] + sum(gains[k, j] * bj for j, bj in zip(others, pattern))
            total += q_function(mean / noise_std)
        out[k] = total / 2 ** (n_users - 1)
    return out


def ber_decorrelator(r_matrix, amplitudes, sigma):
    """Closed form: Q(A_k / (sigma sqrt([R^-1]_kk))). Does not depend on the
    other users' amplitudes: the decorrelator is near-far resistant."""
    r_inv = np.linalg.inv(r_matrix)
    return np.array([
        q_function(a / (sigma * math.sqrt(r_inv[k, k])))
        for k, a in enumerate(amplitudes)
    ])


def wilson_interval(errors, trials, z=3.891):
    """Wilson score interval for a binomial proportion.

    Default z = 3.891 (99.99%). The self-check makes a dozen comparisons at
    once: with 99% intervals one of them would fail by chance about one run
    in ten, and the temptation would be to hunt for a "good" seed. A wider
    interval keeps the whole check reliable without touching the seed.
    """
    p = errors / trials
    denom = 1.0 + z * z / trials
    centre = (p + z * z / (2 * trials)) / denom
    half = z * math.sqrt(p * (1 - p) / trials + z * z / (4 * trials * trials)) / denom
    low = 0.0 if errors == 0 else max(0.0, centre - half)
    return low, centre + half


# --------------------------------------------------------------------------
# Self-check
# --------------------------------------------------------------------------

def self_check(seed=2026, n_bits=1_000_000):
    rng = np.random.default_rng(seed)
    ok = True

    # 1. Walsh codes are orthogonal.
    r_walsh = correlation_matrix(walsh_codes(8, 8))
    walsh_ok = np.allclose(r_walsh, np.eye(8))
    print(f"Walsh N=8: R = I                      {'ok' if walsh_ok else 'FAIL'}")
    ok &= walsh_ok

    # 2. Gold codes of length 31: periodic cross-correlations are three-valued
    #    {-1, -9, 7} (unnormalised).
    gold = np.rint(gold_codes_31(33) * math.sqrt(31)).astype(int)
    values = set()
    for i in range(33):
        for j in range(i + 1, 33):
            for s in range(31):
                values.add(int(gold[:, i] @ np.roll(gold[:, j], s)))
    gold_ok = values <= {-1, -9, 7}
    print(f"Gold N=31: cross-correlations {sorted(values)}  {'ok' if gold_ok else 'FAIL'}")
    ok &= gold_ok

    # 3. Near-far scenario: 4 users, random codes of length 15,
    #    user 0 is weak, user 3 is 20 dB stronger.
    codes = random_codes(15, 4, rng)
    amplitudes = np.array([1.0, 2.0, 4.0, 10.0])
    sigma = sigma_from_ebn0_db(7.0, amplitude=1.0)
    r_matrix = correlation_matrix(codes)
    bits, y = simulate(codes, amplitudes, sigma, n_bits, rng)

    print("\nR =\n", np.round(r_matrix, 3))
    print(f"\nEb/N0 of user 0 = 7 dB, sigma = {sigma:.4f}, {n_bits} bits per user")
    print("single-user bound per user:",
          " ".join(f"{ber_single_user(a, sigma):.3e}" for a in amplitudes))

    linear = {
        "matched filter": np.eye(4),
        "decorrelator": decorrelator_matrix(r_matrix),
        "MMSE": mmse_matrix(r_matrix, amplitudes, sigma),
    }
    print(f"\n{'detector':16s} {'user':>4s} {'theory':>10s} {'simulated':>10s}  99.99% interval")
    for name, m_matrix in linear.items():
        theory = ber_linear(m_matrix, r_matrix, amplitudes, sigma)
        errors = (detect_linear(y, m_matrix) != bits).sum(axis=0)
        for k in range(4):
            lo, hi = wilson_interval(int(errors[k]), n_bits)
            inside = lo <= theory[k] <= hi
            ok &= inside
            print(f"{name:16s} {k:4d} {theory[k]:10.3e} {errors[k] / n_bits:10.3e}"
                  f"  [{lo:.3e}, {hi:.3e}] {'ok' if inside else 'FAIL'}")

    closed = ber_decorrelator(r_matrix, amplitudes, sigma)
    general = ber_linear(linear["decorrelator"], r_matrix, amplitudes, sigma)
    same = np.allclose(closed, general, rtol=1e-9, atol=0)
    print(f"\ndecorrelator closed form == general formula   {'ok' if same else 'FAIL'}")
    ok &= bool(same)

    print(f"\n{'detector':16s} " + " ".join(f"user {k:d}   " for k in range(4)))
    for name, decisions in {
        "SIC": detect_sic(y, r_matrix, amplitudes),
        "optimal (ML)": detect_ml(y, r_matrix, amplitudes),
    }.items():
        ber = (decisions != bits).mean(axis=0)
        print(f"{name:16s} " + " ".join(f"{p:.3e}" for p in ber))

    print("\nALL CHECKS PASSED" if ok else "\nSOME CHECKS FAILED")
    return ok


if __name__ == "__main__":
    raise SystemExit(0 if self_check() else 1)
