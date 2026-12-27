/** Orbits as every GPS satellite broadcasts them, and where they put it. IS-GPS-200, 20.3.3. */

export const LIGHT_SPEED = 299_792_458;
const MU = 3.986005e14;
const EARTH_RATE = 7.2921151467e-5;
const RELATIVITY = -4.442807633e-10;
const HALF_WEEK_S = 302_400;

export type Vector = readonly [number, number, number];

/** Broadcast parameters: metres, seconds, radians. */
export interface Orbit {
  prn: number;
  /** 0 when the satellite declares itself healthy. */
  health: number;
  toe: number;
  sqrtA: number;
  e: number;
  m0: number;
  deltaN: number;
  omega: number;
  omega0: number;
  omegaDot: number;
  i0: number;
  iDot: number;
  cuc: number;
  cus: number;
  crc: number;
  crs: number;
  cic: number;
  cis: number;
  af0: number;
  af1: number;
  af2: number;
  tgd: number;
}

/** Earth-fixed position (m) at a time of the GPS week, and clock error (s). */
export function satelliteAt(o: Orbit, timeS: number): { position: Vector; clockS: number } {
  let tk = timeS - o.toe;
  if (tk > HALF_WEEK_S) tk -= 2 * HALF_WEEK_S;
  if (tk < -HALF_WEEK_S) tk += 2 * HALF_WEEK_S;
  const a = o.sqrtA * o.sqrtA;
  const mean = o.m0 + (Math.sqrt(MU / (a * a * a)) + o.deltaN) * tk;
  // Kepler's equation by Newton's method.
  let ecc = mean;
  for (let k = 0; k < 8; k++) {
    ecc -= (ecc - o.e * Math.sin(ecc) - mean) / (1 - o.e * Math.cos(ecc));
  }
  const phi = Math.atan2(Math.sqrt(1 - o.e * o.e) * Math.sin(ecc), Math.cos(ecc) - o.e) + o.omega;
  const s2 = Math.sin(2 * phi);
  const c2 = Math.cos(2 * phi);
  const u = phi + o.cus * s2 + o.cuc * c2;
  const r = a * (1 - o.e * Math.cos(ecc)) + o.crs * s2 + o.crc * c2;
  const tilt = o.i0 + o.iDot * tk + o.cis * s2 + o.cic * c2;
  const node = o.omega0 + (o.omegaDot - EARTH_RATE) * tk - EARTH_RATE * o.toe;
  const px = r * Math.cos(u);
  const py = r * Math.sin(u);
  return {
    position: [
      px * Math.cos(node) - py * Math.cos(tilt) * Math.sin(node),
      px * Math.sin(node) + py * Math.cos(tilt) * Math.cos(node),
      py * Math.sin(tilt),
    ],
    clockS: o.af0 + tk * (o.af1 + tk * o.af2) + RELATIVITY * o.e * o.sqrtA * Math.sin(ecc) - o.tgd,
  };
}

/** What a receiver measures at `timeS`: range minus satellite clock (m), and where the satellite was. */
export function pseudorange(
  o: Orbit,
  receiver: Vector,
  timeS: number,
): { metres: number; satellite: Vector } {
  let travel = 0.075;
  let distance = 0;
  let clockS = 0;
  let satellite: Vector = [0, 0, 0];
  for (let k = 0; k < 4; k++) {
    const sent = satelliteAt(o, timeS - travel);
    // The Earth turns while the signal travels.
    const c = Math.cos(EARTH_RATE * travel);
    const s = Math.sin(EARTH_RATE * travel);
    const [x, y, z] = sent.position;
    satellite = [c * x + s * y, c * y - s * x, z];
    clockS = sent.clockS;
    distance = Math.hypot(
      satellite[0] - receiver[0],
      satellite[1] - receiver[1],
      satellite[2] - receiver[2],
    );
    travel = distance / LIGHT_SPEED;
  }
  return { metres: distance - LIGHT_SPEED * clockS, satellite };
}

/** WGS 84 latitude, longitude (degrees) and height (m). */
export function geodetic([x, y, z]: Vector): { lat: number; lon: number; height: number } {
  const a = 6_378_137;
  const e2 = 6.69437999014e-3;
  const r = Math.hypot(x, y);
  let lat = Math.atan2(z, r * (1 - e2));
  let height = 0;
  for (let k = 0; k < 6; k++) {
    const n = a / Math.sqrt(1 - e2 * Math.sin(lat) ** 2);
    height = r / Math.cos(lat) - n;
    lat = Math.atan2(z, r * (1 - (e2 * n) / (n + height)));
  }
  return { lat: (lat * 180) / Math.PI, lon: (Math.atan2(y, x) * 180) / Math.PI, height };
}
