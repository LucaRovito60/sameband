"""Writes tests/golden/gps.json from the recordings in public/gps with the NumPy receiver.

Positions are left out on purpose: residuals and distances say as much about the code,
and nothing about where somebody's antenna is.
"""

from __future__ import annotations

import json
import pathlib

import numpy as np

import gps_reference as gps

ROOT = pathlib.Path(__file__).parent.parent
DATA = ROOT / "public" / "gps"
DOPPLERS = np.arange(-6000, 6001, 250)


def load_i8(name):
    v = np.fromfile(DATA / name, np.int8).astype(float)
    x = v[::2] + 1j * v[1::2]
    return x - x.mean()


def load_i1(name):
    v = 2.0 * np.unpackbits(np.fromfile(DATA / name, np.uint8)) - 1
    return v[::2] + 1j * v[1::2]


def unused_codes():
    """G2 delays that belong to none of the 210 codes of the GPS family assigned to someone."""
    return [1.0 - 2.0 * (gps.G1 ^ np.roll(gps.G2, k)) for k in (250, 4, 1010, 510, 511, 949, 253, 9, 475)]


def survey(x, fs, n_ms):
    return {
        "unusedMaxDb": max(gps.search(x, fs, c, DOPPLERS, n_ms)["ratioDb"] for c in unused_codes()),
        "satellites": {str(p): gps.search(x, fs, gps.ca_code(p), DOPPLERS, n_ms) for p in range(1, 33)},
    }


def rounded(value):
    if isinstance(value, dict):
        return {k: rounded(v) for k, v in value.items()}
    if isinstance(value, (list, tuple, np.ndarray)):
        return [rounded(v) for v in value]
    if isinstance(value, (float, np.floating)):
        return round(float(value), 6)
    return int(value) if isinstance(value, np.integer) else value


def main():
    out = {"codes": {str(p): "".join(map(str, gps.ca_bits(p)[:20])) for p in range(1, 33)}}

    x, fs = load_i8("patch-33ms.i8"), 4e6
    out["patch"] = survey(x, fs, 10)
    sky = json.loads((DATA / "orbits.json").read_text())
    ephs = {o["prn"]: o for o in sky["orbits"]}
    t = sky["startS"]
    measures = {}
    for prn in ephs:
        peak = out["patch"]["satellites"][str(prn)]
        lock = gps.refine(x, fs, gps.ca_code(prn), peak["dopplerHz"], peak["phaseSamples"])
        measures[prn] = {k: lock[k] for k in ("dopplerHz", "startChips")}
    out["measures"] = {str(p): m for p, m in measures.items()}

    fixes = {}
    for name in ("all", *ephs):
        some = {p: m for p, m in measures.items() if p != name}
        start, _ = gps.doppler_fix(some, ephs, t)
        fixes[name] = gps.code_fix(some, ephs, t, start)
    good = fixes[11][0]
    out["fixes"] = {
        str(name): {
            "timeErrorS": shift,
            "residuals": left,
            "metresFromGood": float(np.linalg.norm(where - good)),
        }
        for name, (where, shift, left) in fixes.items()
    }

    # The antenna where the six healthy satellites put it; all seven are judged.
    out["doppler"] = gps.doppler_check(measures, ephs, good, t + fixes[11][1])

    x, fs = load_i8("dish-100ms.i8"), 2e6
    out["dish"] = survey(x, fs, 100)
    peak = out["dish"]["satellites"]["6"]
    lock = gps.refine(x, fs, gps.ca_code(6), peak["dopplerHz"], peak["phaseSamples"])
    left = gps.cancel(x, fs, gps.ca_code(6), lock["dopplerHz"], lock["startChips"])
    out["dishWithout6"] = survey(left, fs, 100)

    x = load_i1("dish-3s.i1")
    peak = gps.search(x, fs, gps.ca_code(6), DOPPLERS, 10)
    lock = gps.refine(x[:200_000], fs, gps.ca_code(6), peak["dopplerHz"], peak["phaseSamples"])
    n_ms = (len(x) - peak["phaseSamples"]) // 2000
    prompt = gps.correlate_ms(
        x, fs, gps.ca_code(6), lock["dopplerHz"], lock["startChips"], 0.0, peak["phaseSamples"], n_ms
    )
    first, bits = gps.message_bits(prompt)
    out["message"] = {"first": first, **gps.read_time(bits)}

    path = ROOT / "tests" / "golden" / "gps.json"
    path.write_text(json.dumps(rounded(out), indent=1) + "\n")
    print(json.dumps(rounded({k: out[k] for k in ("message", "measures", "fixes", "doppler")}), indent=1))


if __name__ == "__main__":
    main()
