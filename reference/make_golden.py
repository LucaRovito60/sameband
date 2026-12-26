"""Writes tests/golden/*.json from the Python reference.

The TypeScript core never sees this code, only its numbers: every input a test
needs (codes, matched-filter outputs, amplitudes) is stored next to the
expected result.

Run with `npm run golden`.
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np

import mud_reference as ref

OUT = Path(__file__).resolve().parent.parent / "tests" / "golden"
SEED = 2026


def write(name, data):
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / name).write_text(json.dumps(data, indent=1) + "\n")
    print("wrote", OUT / name)


def chips(codes):
    """Codes as integer chips, one row per user."""
    return np.rint(codes * math.sqrt(codes.shape[0])).astype(int).T.tolist()


def make_codes(rng):
    families = {
        "walsh-8": ref.walsh_codes(8, 8),
        "walsh-16": ref.walsh_codes(16, 5),
        "gold-31": ref.gold_codes_31(33),
        "random-15": ref.random_codes(15, 4, rng),
        "random-7": ref.random_codes(7, 5, rng),
    }
    return {
        name: {"chips": chips(c), "R": ref.correlation_matrix(c).tolist()}
        for name, c in families.items()
    }


def scenarios(rng):
    """The verified near-far case first, then other shapes."""
    near_far = ref.random_codes(15, 4, np.random.default_rng(SEED))
    return {
        "near-far": (near_far, [1.0, 2.0, 4.0, 10.0], 7.0),
        "one-user": (ref.random_codes(7, 1, rng), [1.0], 4.0),
        "orthogonal": (ref.walsh_codes(8, 4), [1.0, 3.0, 0.5, 10.0], 5.0),
        "gold-equal": (ref.gold_codes_31(8), [1.0] * 8, 6.0),
        "random-crowded": (ref.random_codes(15, 7, rng),
                           [1.0, 1.5, 0.7, 2.0, 3.0, 1.0, 5.0], 8.0),
        "gold-near-far": (ref.gold_codes_31(10),
                          [1.0, 10.0, 3.0, 3.0, 1.0, 2.0, 5.0, 1.0, 0.5, 8.0], 9.0),
    }


def make_detectors(rng, cases):
    out = {}
    for name, (codes, amps, ebn0_db) in cases.items():
        amplitudes = np.array(amps)
        sigma = ref.sigma_from_ebn0_db(ebn0_db)
        r_matrix = ref.correlation_matrix(codes)
        _, y = ref.simulate(codes, amplitudes, sigma, 40, rng)
        dec = ref.decorrelator_matrix(r_matrix)
        mmse = ref.mmse_matrix(r_matrix, amplitudes, sigma)
        out[name] = {
            "chips": chips(codes),
            "amplitudes": amps,
            "ebN0Db": ebn0_db,
            "sigma": sigma,
            "y": y.tolist(),
            "decorrelatorMatrix": dec.tolist(),
            "mmseMatrix": mmse.tolist(),
            "decisions": {
                "mf": ref.detect_matched_filter(y).tolist(),
                "decorrelator": ref.detect_linear(y, dec).tolist(),
                "mmse": ref.detect_linear(y, mmse).tolist(),
                "sic": ref.detect_sic(y, r_matrix, amplitudes).tolist(),
                "ml": ref.detect_ml(y, r_matrix, amplitudes).tolist(),
            },
        }
    return out


def make_theory(cases):
    q_points = [-8.0, -2.5, -0.3, 0.0, 1e-3, 0.5, 1.0, 1.9, 2.4, 2.6, 3.0, 3.5, 3.6,
                4.0, 5.0, 6.5, 8.0, 12.0, 20.0, 30.0, 37.0]
    grid = []
    for name, (codes, amps, _) in cases.items():
        amplitudes = np.array(amps)
        r_matrix = ref.correlation_matrix(codes)
        for ebn0_db in (-2.0, 3.0, 7.0, 12.0):
            sigma = ref.sigma_from_ebn0_db(ebn0_db)
            mmse = ref.mmse_matrix(r_matrix, amplitudes, sigma)
            grid.append({
                "scenario": name,
                "ebN0Db": ebn0_db,
                "singleUser": [ref.ber_single_user(a, sigma) for a in amps],
                "mf": ref.ber_linear(np.eye(len(amps)), r_matrix, amplitudes, sigma).tolist(),
                "decorrelator": ref.ber_decorrelator(r_matrix, amplitudes, sigma).tolist(),
                "mmse": ref.ber_linear(mmse, r_matrix, amplitudes, sigma).tolist(),
            })
    wilson = []
    for errors, trials, z in ((0, 1000, 3.891), (3, 1000, 1.96), (120, 10_000, 3.891), (50, 50, 1.96)):
        low, high = ref.wilson_interval(errors, trials, z)
        wilson.append({"errors": errors, "trials": trials, "z": z, "low": low, "high": high})
    return {"q": [[x, ref.q_function(x)] for x in q_points], "ber": grid, "wilson": wilson}


if __name__ == "__main__":
    rng = np.random.default_rng(SEED)
    write("codes.json", make_codes(rng))
    cases = scenarios(rng)
    write("detectors.json", make_detectors(rng, cases))
    write("theory.json", make_theory(cases))
