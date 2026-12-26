/**
 * Energy spectrum of one bit pulse made of N rectangular chips of height
 * `chips[i]`. Frequencies are in units of the bit rate 1/T, and the result is
 * scaled so that an unspread bit (one chip) of unit energy has value 1 at f = 0:
 *
 *   |S(f)|^2 = sinc^2(f/N) / N * |sum_i c_i e^(-j 2 pi f i / N)|^2
 *
 * where sum_i c_i^2 = 1. The area under the curve is the energy, 1 in both cases.
 */
export function pulseSpectrum(chips: ArrayLike<number>, f: number): number {
  const n = chips.length;
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const phase = (2 * Math.PI * f * i) / n;
    re += chips[i] * Math.cos(phase);
    im -= chips[i] * Math.sin(phase);
  }
  const x = (Math.PI * f) / n;
  const sinc = x === 0 ? 1 : Math.sin(x) / x;
  return ((re * re + im * im) * sinc * sinc) / n;
}
