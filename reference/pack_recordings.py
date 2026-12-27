"""Writes public/gps/: the recordings, orbits and coastline used by the GPS page.

The originals are not in the repository. See public/gps/SOURCES.md for where they
come from. Usage:

    python3 reference/pack_recordings.py FOLDER

FOLDER holds gps_l1_sample.dat and dish_recording_1.dat (github.com/ohmdsp/gps-acquisition),
brdc.gz (IGS broadcast orbits of 27 March 2022) and land.json (Natural Earth, 1:110m land).
"""

from __future__ import annotations

import gzip
import json
import pathlib
import sys

import numpy as np

from gps_reference import read_rinex

OUT = pathlib.Path(__file__).parent.parent / "public" / "gps"
# 16-bit samples of the first recording are divided by this and rounded to 8 bits.
SCALE = 48
PRNS = [2, 11, 12, 22, 25, 31, 32]
KEEP = (
    "toe sqrtA e m0 deltaN omega omega0 omegaDot i0 iDot cuc cus crc crs cic cis "
    "af0 af1 af2 tgd health"
).split()
# 27 March 2022 was a Sunday, the first day of the GPS week; GPS is 18 s ahead of UTC.
START_S = 11 * 3600 + 32 * 60 + 4.2147593125 + 18


def main(folder: pathlib.Path) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    patch = np.fromfile(folder / "gps_l1_sample.dat", "<i2")
    np.clip(np.round(patch / SCALE), -127, 127).astype(np.int8).tofile(OUT / "patch-33ms.i8")

    dish = np.fromfile(folder / "dish_recording_1.dat", np.int8)
    dish[: 2 * 200_000].tofile(OUT / "dish-100ms.i8")
    np.packbits(dish >= 0).tofile(OUT / "dish-3s.i1")

    records = read_rinex(gzip.open(folder / "brdc.gz", "rt").read(), PRNS)
    orbits = []
    for prn in PRNS:
        eph = min(records[prn], key=lambda r: abs(r["toe"] - START_S))
        orbits.append({"prn": prn, **{k: eph[k] for k in KEEP}})
    (OUT / "orbits.json").write_text(json.dumps({"startS": START_S, "orbits": orbits}) + "\n")

    land = json.loads((folder / "land.json").read_text())
    rings = []
    for feature in land["features"]:
        geometry = feature["geometry"]
        polygons = geometry["coordinates"]
        if geometry["type"] == "Polygon":
            polygons = [polygons]
        for polygon in polygons:
            ring = [[round(a, 1), round(b, 1)] for a, b in polygon[0]]
            if len(ring) > 7:
                rings.append([v for point in ring for v in point])
    (OUT / "land.json").write_text(json.dumps(rings, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    main(pathlib.Path(sys.argv[1]))
