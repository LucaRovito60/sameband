/**
 * Natural logarithm and exponential built only from IEEE-754 basic operations.
 *
 * `Math.log` and `Math.exp` may differ in the last digit between browsers. Every
 * random draw and every training step goes through these two functions instead,
 * so a shared link gives the same numbers on every machine.
 */

const f64 = new Float64Array(1);
const u32 = new Uint32Array(f64.buffer);
f64[0] = 1;
const HI = u32[1] === 0x3ff00000 ? 1 : 0;

// ln 2 split in two: k * LN2_HI is exact for |k| < 2^20.
const LN2_HI = 6.9314718036912381649e-1;
const LN2_LO = 1.90821492927058770002e-10;

/** ln(x) for positive, normal, finite x. */
export function log(x: number): number {
  if (!(x > 0)) return x === 0 ? -Infinity : NaN;
  if (x === Infinity) return Infinity;
  // x = m * 2^e with m in [sqrt(1/2), sqrt(2)).
  f64[0] = x;
  let e = (u32[HI] >>> 20) - 1023;
  u32[HI] = (u32[HI] & 0x000fffff) | 0x3ff00000;
  let m = f64[0];
  if (m > Math.SQRT2) {
    m /= 2;
    e += 1;
  }
  // ln m = 2 atanh(s) = 2 (s + s^3/3 + s^5/5 + ...), |s| < 0.172.
  const s = (m - 1) / (m + 1);
  const s2 = s * s;
  let series = 0;
  for (let n = 23; n >= 3; n -= 2) series = (series + 1 / n) * s2;
  return e * LN2_HI + (2 * s + (2 * s * series + e * LN2_LO));
}

/** e^x. Underflows to 0 below about -708, overflows to Infinity above about 709. */
export function exp(x: number): number {
  if (x !== x) return NaN;
  if (x > 709) return Infinity;
  if (x < -708) return 0;
  // x = k ln 2 + r with |r| <= ln(2)/2, then a Taylor series for e^r.
  const k = Math.round(x / Math.LN2);
  const r = x - k * LN2_HI - k * LN2_LO;
  let series = 1;
  for (let n = 14; n >= 1; n--) series = 1 + (series * r) / n;
  f64[0] = 1;
  u32[HI] = (k + 1023) << 20;
  return series * f64[0];
}
