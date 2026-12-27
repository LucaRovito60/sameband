"""GPS L1 C/A receiver in NumPy: from raw samples to a position.

Independent of the TypeScript core on purpose: the codes come from delayed copies
of G2 instead of register taps, the search shifts the signal instead of its
spectrum, and the equations are solved with numpy.linalg.

Sources: IS-GPS-200 for codes, orbits and the message; the five-unknown position
fix is the coarse-time solution of assisted GPS.
"""

from __future__ import annotations

import math

import numpy as np

C = 299_792_458.0
L1 = 1575.42e6
CHIP_RATE = 1.023e6
MU = 3.986005e14
OMEGA_E = 7.2921151467e-5
F_REL = -4.442807633e-10
MS = C * 1e-3

# Delay of G2, in chips, for PRN 1 to 32.
G2_DELAY = [5, 6, 7, 8, 17, 18, 139, 140, 141, 251, 252, 254, 255, 256, 257, 258]
G2_DELAY += [469, 470, 471, 472, 473, 474, 509, 512, 513, 514, 515, 516, 859, 860, 861, 862]


def g_sequences():
    g1, g2, a, b = [1] * 10, [1] * 10, [], []
    for _ in range(1023):
        a.append(g1[9])
        b.append(g2[9])
        g1 = [g1[2] ^ g1[9]] + g1[:9]
        g2 = [g2[1] ^ g2[2] ^ g2[5] ^ g2[7] ^ g2[8] ^ g2[9]] + g2[:9]
    return np.array(a), np.array(b)


G1, G2 = g_sequences()


def ca_bits(prn):
    return G1 ^ np.roll(G2, G2_DELAY[prn - 1])


def ca_code(prn):
    return 1.0 - 2.0 * ca_bits(prn)


def sampled(code, chips):
    return code[np.floor(chips).astype(int) % 1023]


def search(x, fs, code, dopplers, n_ms):
    """Sum over milliseconds of |correlation|^2; ratio of the peak to the median."""
    n = round(fs / 1000)
    t = np.arange(n_ms * n) / fs
    reference = np.conj(np.fft.fft(sampled(code, np.arange(n) * CHIP_RATE / fs)))
    best = (-1.0, 0.0, 0)
    for d in dopplers:
        blocks = (x[: n_ms * n] * np.exp(-2j * np.pi * d * t)).reshape(n_ms, n)
        power = (np.abs(np.fft.ifft(np.fft.fft(blocks, axis=1) * reference, axis=1)) ** 2).sum(0)
        k = int(power.argmax())
        ratio = power[k] / np.median(power)
        if ratio > best[0]:
            best = (ratio, float(d), k)
    return {"ratioDb": 10 * math.log10(best[0]), "dopplerHz": best[1], "phaseSamples": best[2]}


def correlate_ms(x, fs, code, doppler, start_chips, offset, first, n_ms):
    """Correlation of every code period, with the replica advanced by `offset` chips."""
    n = round(fs / 1000)
    i = np.arange(first, first + n_ms * n)
    t = i / fs
    chips = t * CHIP_RATE * (1 + doppler / L1) - start_chips + offset
    return (x[i] * sampled(code, chips) * np.exp(-2j * np.pi * doppler * t)).reshape(n_ms, n).sum(1)


def refine(x, fs, code, doppler, phase_samples):
    """Doppler from the phase of the squared correlations, delay where early equals late."""
    n = round(fs / 1000)
    start = phase_samples / fs * CHIP_RATE
    first = phase_samples
    n_ms = (len(x) - first) // n
    grid = np.arange(-12_500, 12_501) * 0.02
    k = np.arange(n_ms) * 1e-3
    for _ in range(4):
        p = correlate_ms(x, fs, code, doppler, start, 0.0, first, n_ms)
        spectrum = np.array(
            [abs((p**2 * np.exp(-4j * np.pi * f * k)).sum()) for f in grid[::50]]
        )
        coarse = grid[::50][spectrum.argmax()]
        near = coarse + np.arange(-100, 101) * 0.02
        spectrum = np.array([abs((p**2 * np.exp(-4j * np.pi * f * k)).sum()) for f in near])
        doppler += near[spectrum.argmax()]

        def difference(shift):
            early = correlate_ms(x, fs, code, doppler, start + shift, 0.5, first, n_ms)
            late = correlate_ms(x, fs, code, doppler, start + shift, -0.5, first, n_ms)
            return (abs(early) ** 2).sum() - (abs(late) ** 2).sum()

        low, high = -0.6, 0.6
        for _ in range(16):
            middle = (low + high) / 2
            if difference(middle) > 0:
                high = middle  # the early replica wins: the code starts earlier
            else:
                low = middle
        start += (low + high) / 2
    return {"dopplerHz": doppler, "startChips": start % 1023, "prompt": p}


# --- Orbits -----------------------------------------------------------------

FIELDS = (
    "af0 af1 af2 iode crs deltaN m0 cuc e cus sqrtA toe cic omega0 cis i0 crc omega omegaDot "
    "iDot codesL2 week l2p accuracy health tgd iodc"
).split()


def read_rinex(text, prns):
    """GPS records of a RINEX 3 navigation file."""
    lines = text.split("\n")
    i = next(k for k, line in enumerate(lines) if "END OF HEADER" in line) + 1
    records = {p: [] for p in prns}
    number = lambda s: float(s.replace("D", "E")) if s.strip() else 0.0
    while i < len(lines):
        if not lines[i].startswith("G"):
            i += 1
            continue
        prn = int(lines[i][1:3])
        values = [number(lines[i][23 + 19 * j : 42 + 19 * j]) for j in range(3)]
        for row in range(1, 8):
            values += [number(lines[i + row][4 + 19 * j : 23 + 19 * j]) for j in range(4)]
        if prn in records:
            records[prn].append(dict(zip(FIELDS, values)))
        i += 8
    return records


def satellite(eph, t):
    """Position in the Earth-fixed frame at GPS time t, and clock error."""
    tk = (t - eph["toe"] + 302_400) % 604_800 - 302_400
    a = eph["sqrtA"] ** 2
    m = eph["m0"] + (math.sqrt(MU / a**3) + eph["deltaN"]) * tk
    e = eph["e"]
    ecc = m
    for _ in range(20):
        ecc = m + e * math.sin(ecc)
    nu = math.atan2(math.sqrt(1 - e * e) * math.sin(ecc), math.cos(ecc) - e)
    phi = nu + eph["omega"]
    s2, c2 = math.sin(2 * phi), math.cos(2 * phi)
    u = phi + eph["cus"] * s2 + eph["cuc"] * c2
    r = a * (1 - e * math.cos(ecc)) + eph["crs"] * s2 + eph["crc"] * c2
    i = eph["i0"] + eph["iDot"] * tk + eph["cis"] * s2 + eph["cic"] * c2
    node = eph["omega0"] + (eph["omegaDot"] - OMEGA_E) * tk - OMEGA_E * eph["toe"]
    px, py = r * math.cos(u), r * math.sin(u)
    position = np.array(
        [
            px * math.cos(node) - py * math.cos(i) * math.sin(node),
            px * math.sin(node) + py * math.cos(i) * math.cos(node),
            py * math.sin(i),
        ]
    )
    relativity = F_REL * e * eph["sqrtA"] * math.sin(ecc)
    clock = eph["af0"] + eph["af1"] * tk + eph["af2"] * tk**2 + relativity - eph["tgd"]
    return position, clock


def pseudorange(eph, receiver, t):
    """Range minus the satellite clock, for a signal received at t; and where the satellite was."""
    travel = 0.075
    for _ in range(5):
        p, clock = satellite(eph, t - travel)
        turn = OMEGA_E * travel
        c, s = math.cos(turn), math.sin(turn)
        p = np.array([c * p[0] + s * p[1], c * p[1] - s * p[0], p[2]])
        distance = float(np.linalg.norm(p - receiver))
        travel = distance / C
    return distance - C * clock, p


def geodetic(p):
    """WGS 84 latitude, longitude (degrees) and height (m)."""
    a, e2 = 6_378_137.0, 6.69437999014e-3
    lon = math.atan2(p[1], p[0])
    r = math.hypot(p[0], p[1])
    lat = math.atan2(p[2], r * (1 - e2))
    for _ in range(10):
        n = a / math.sqrt(1 - e2 * math.sin(lat) ** 2)
        h = r / math.cos(lat) - n
        lat = math.atan2(p[2], r * (1 - e2 * n / (n + h)))
    return math.degrees(lat), math.degrees(lon), h


def troposphere(receiver, sat):
    up = receiver / np.linalg.norm(receiver)
    line = sat - receiver
    return 2.4 / (float(line @ up) / float(np.linalg.norm(line)) + 0.02)


def range_rate(eph, receiver, t):
    return pseudorange(eph, receiver, t + 0.5)[0] - pseudorange(eph, receiver, t - 0.5)[0]


def doppler_fix(measures, ephs, t):
    """Position to about a kilometre from Doppler alone, with the height set to zero."""
    prns = list(measures)
    centre = sum(pseudorange(ephs[p], np.ones(3), t)[1] for p in prns)
    state = np.append(centre / np.linalg.norm(centre) * 6_371_000, 0.0)
    observed = np.array([-measures[p]["dopplerHz"] * C / L1 for p in prns])

    def model(s):
        rates = [range_rate(ephs[p], s[:3], t) + s[3] for p in prns]
        return np.array([*rates, geodetic(s[:3])[2] * 1e-3])

    for _ in range(12):
        base = model(state)
        steps = [100.0, 100.0, 100.0, 1.0]
        jacobian = np.array(
            [(model(state + np.eye(4)[j] * steps[j]) - base) / steps[j] for j in range(4)]
        ).T
        state = state + np.linalg.lstsq(jacobian, np.append(observed, 0.0) - base, rcond=None)[0]
    return state[:3], state[3]


def code_fix(measures, ephs, t, start):
    """Position, clock and time error from code delays known modulo 1 ms."""
    prns = list(measures)
    receiver, shift, bias = start.copy(), 0.0, None
    for _ in range(10):
        rows, residuals = [], []
        predicted = {p: pseudorange(ephs[p], receiver, t + shift) for p in prns}
        measured = {p: measures[p]["startChips"] / CHIP_RATE * C for p in prns}
        if bias is None:
            bias = measured[prns[0]] - predicted[prns[0]][0]
        for p in prns:
            range_, sat = predicted[p]
            r = measured[p] - range_ - troposphere(receiver, sat) - bias
            residuals.append((r + MS / 2) % MS - MS / 2)
            away = (receiver - sat) / np.linalg.norm(receiver - sat)
            rows.append([*away, 1.0, range_rate(ephs[p], receiver, t + shift)])
        step = np.linalg.lstsq(np.array(rows), np.array(residuals), rcond=None)[0]
        receiver, bias, shift = receiver + step[:3], bias + step[3], shift + step[4]
    left = np.array(residuals) - np.array(rows) @ step
    return receiver, shift, left


def doppler_check(measures, ephs, receiver, t):
    """Measured Doppler against the orbits, for an antenna that stands still.

    Velocities are taken in a frame that does not turn with the Earth: there the
    satellite moves with its orbit and the antenna with the ground. One number is
    common to all satellites, the error of the radio's own oscillator, and is
    taken as the mean difference. The periodic relativistic term of the satellite
    clock is left out: it is worth about 0.01 Hz.
    """
    spin = np.array([0.0, 0.0, OMEGA_E])
    h = 0.05
    predicted = {}
    for p in measures:
        eph = ephs[p]
        _, sat = pseudorange(eph, receiver, t)
        travel = float(np.linalg.norm(sat - receiver)) / C
        sent = t - travel
        before, after = satellite(eph, sent - h)[0], satellite(eph, sent + h)[0]
        fixed = satellite(eph, sent)[0]
        velocity = (after - before) / (2 * h) + np.cross(spin, fixed)
        turn = OMEGA_E * travel
        c, s = math.cos(turn), math.sin(turn)
        velocity = np.array([c * velocity[0] + s * velocity[1], c * velocity[1] - s * velocity[0], velocity[2]])
        line = (sat - receiver) / np.linalg.norm(sat - receiver)
        closing = float(line @ (velocity - np.cross(spin, receiver)))
        rate = closing / (1 + float(line @ velocity) / C) - C * eph["af1"]
        predicted[p] = -rate * L1 / C
    offset = float(np.mean([measures[p]["dopplerHz"] - predicted[p] for p in measures]))
    return {
        "offsetHz": offset,
        "predictedHz": {str(p): predicted[p] for p in measures},
        "residualsHz": {str(p): measures[p]["dopplerHz"] - predicted[p] - offset for p in measures},
    }


# --- Removing a satellite ---------------------------------------------------


def cancel(x, fs, code, doppler, start_chips):
    """Subtracts, code period by code period, the best fit of three replicas half a chip apart."""
    n = round(fs / 1000)
    i = np.arange(len(x))
    t = i / fs
    chips = t * CHIP_RATE * (1 + doppler / L1) - start_chips
    carrier = np.exp(2j * np.pi * doppler * t)
    replicas = np.stack([sampled(code, chips + o) * carrier for o in (0.0, 0.5, -0.5)], axis=1)
    out = x.astype(complex)
    # Blocks follow the code, so that a data bit never changes inside one.
    first = round(start_chips / CHIP_RATE * fs) % n
    edges = [0, *range(first, len(x), n), len(x)]
    for a, b in zip(edges, edges[1:]):
        if b > a:
            fit = np.linalg.lstsq(replicas[a:b], out[a:b], rcond=None)[0]
            out[a:b] -= replicas[a:b] @ fit
    return out


# --- The navigation message -------------------------------------------------

# Bits of each parity equation: D29* and D30* of the word before, then the 24 data bits.
PARITY_MASKS = [0xBB1F3480, 0x5D8F9A40, 0xAEC7CD00, 0x5763E680, 0x6BB1F340, 0x8B7A89C0]


def message_bits(prompt):
    """Data bits, up to a common sign, and the code period where the first one starts."""
    kernel = np.ones(101)
    phase = np.unwrap(np.angle(np.convolve(prompt**2, kernel, mode="same"))) / 2
    level = (prompt * np.exp(-1j * phase)).real
    flips = np.nonzero(np.diff(np.sign(level)))[0] + 1
    first = int(np.bincount(flips % 20, minlength=20).argmax())
    count = (len(level) - first) // 20
    sums = level[first : first + 20 * count].reshape(count, 20).sum(1)
    return first, (sums < 0).astype(int)


def word_value(bits, start):
    """The 24 data bits as a number, or None if the parity fails."""
    d29, d30 = int(bits[start - 2]), int(bits[start - 1])
    data = [int(b) ^ d30 for b in bits[start : start + 24]]
    register = int("".join(map(str, [d29, d30, *data])), 2) << 6
    for mask, sent in zip(PARITY_MASKS, bits[start + 24 : start + 30]):
        if bin(register & mask).count("1") % 2 != sent:
            return None
    return int("".join(map(str, data)), 2)


def read_time(bits):
    """First subframe 1 with three good words: its place, seconds of the week, week modulo 1024."""
    for candidate in (bits, 1 - bits):
        for start in range(2, len(bits) - 89):
            words = [word_value(candidate, start + 30 * k) for k in range(3)]
            if None in words or words[0] >> 16 != 0b10001011:
                continue
            if (words[1] >> 2) & 7 == 1:
                return {
                    "start": start,
                    "timeOfWeekS": (words[1] >> 7) * 6 - 6,
                    "week": words[2] >> 14,
                }
    return None
