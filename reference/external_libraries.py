"""Error counts from simulators written by other people, for tests/golden/external.json.

Not part of `npm run golden`: it needs two libraries that the project does not
use. In an environment of its own:

    pip install scikit-commpy==0.6.0 komm==0.38.0
    python3 reference/external_libraries.py

CommPy runs its own Monte Carlo loop. Its modems number the points in natural
binary order, so their bit error rate is not the one of Gray mapping; with the
points reordered it is. komm provides modulation, noise and decisions, and the
loop is here.
"""

import json
import math
from pathlib import Path

import numpy as np

np.complex = complex  # CommPy 0.6.0 imports this name, which NumPy has removed

import commpy.channels as channels
import commpy.links as links
import commpy.modulation as modulation
import komm

GRID = {"qpsk": [0, 2, 4, 6], "qam16": [0, 2, 4, 6, 8]}
BITS = {"qpsk": 2, "qam16": 4}
GRAY = [0, 1, 3, 2]
BLOCK, TARGET = 10_000, 200


def commpy_run(kind, modem, seed, snr_is_ebn0=False):
    np.random.seed(seed)
    k = BITS[kind]
    link = links.LinkModel(
        modem.modulate, channels.SISOFlatChannel(None, (1 + 0j, 0j)),
        lambda y, h, points, variance: modem.demodulate(y, "hard"),
        k, modem.constellation, modem.Es,
    )
    # CommPy documents its SNR as Eb/N0 + 10 log10(bits per symbol).
    snr = np.array(GRID[kind], float) + (0 if snr_is_ebn0 else 10 * math.log10(k))
    _, errors, _, blocks = link.link_performance_full_metrics(snr, 60, TARGET, BLOCK)
    return [
        [db, int(e.sum()), int(n.sum()) * BLOCK]
        for db, e, n in zip(GRID[kind], errors, blocks) if n.sum() > 0
    ]


def gray_modem(kind):
    modem = modulation.PSKModem(4) if kind == "qpsk" else modulation.QAMModem(16)
    points = np.array(modem.constellation)
    reordered = points.copy()
    if kind == "qpsk":
        reordered[GRAY] = points
    else:
        index = [4 * a + b for a in GRAY for b in GRAY]
        reordered[index] = points
    modem.constellation = reordered
    return modem


def komm_run(kind, seed):
    k = BITS[kind]
    if kind == "qpsk":
        points, labels = komm.PSKConstellation(4), komm.ReflectedLabeling(2)
    else:
        points, labels = komm.QAMConstellation(16), komm.ReflectedRectangularLabeling(4)
    rng = np.random.default_rng(seed)
    result = []
    for db in GRID[kind]:
        channel = komm.GaussianChannel(points.mean_energy() / (k * 10 ** (db / 10)), rng=rng)
        errors = bits = 0
        while errors < TARGET and bits < 600_000:
            sent = rng.integers(0, 2, BLOCK)
            received = channel.transmit(points.indices_to_symbols(labels.bits_to_indices(sent)))
            errors += int((labels.indices_to_bits(points.closest_indices(received)) != sent).sum())
            bits += BLOCK
        result.append([db, errors, bits])
    return result


def main():
    rows = []
    for seed in range(1, 11):
        for kind, modem in (("qpsk", modulation.PSKModem(4)), ("qam16", modulation.QAMModem(16))):
            for case, points in (
                ("CommPy", commpy_run(kind, modem, seed)),
                ("CommPy, Eb/N0 passed as SNR", commpy_run(kind, modem, seed, snr_is_ebn0=True)),
                ("CommPy, points in Gray order", commpy_run(kind, gray_modem(kind), seed)),
                ("komm", komm_run(kind, seed)),
            ):
                rows.append({"modulation": kind, "case": case, "seed": seed, "points": points})
    lines = ",\n".join(json.dumps(r, separators=(",", ":")) for r in rows)
    out = Path(__file__).resolve().parent.parent / "tests" / "golden" / "external.json"
    out.write_text(f"[\n{lines}\n]\n")


if __name__ == "__main__":
    main()
