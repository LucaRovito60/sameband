/**
 * Fourier transform of any length, fast when the length has small factors:
 * one code period of a recording is 2000 or 4000 samples, not a power of two.
 * Stockham algorithm, which needs no reordering at the end.
 */
export class Fft {
  readonly size: number;
  private readonly factors: number[] = [];
  private readonly cos: Float64Array;
  private readonly sin: Float64Array;
  private readonly spareRe: Float64Array;
  private readonly spareIm: Float64Array;

  constructor(size: number) {
    if (!Number.isInteger(size) || size < 1) {
      throw new RangeError('The length must be a positive integer');
    }
    this.size = size;
    let rest = size;
    for (let p = 5; p >= 4; p--) {
      while (rest % p === 0) {
        this.factors.push(p);
        rest /= p;
      }
    }
    for (let p = 2; rest > 1; p++) {
      while (rest % p === 0) {
        this.factors.push(p);
        rest /= p;
      }
    }
    // exp(-j 2 pi k / n)
    this.cos = Float64Array.from({ length: size }, (_, k) => Math.cos((2 * Math.PI * k) / size));
    this.sin = Float64Array.from({ length: size }, (_, k) => -Math.sin((2 * Math.PI * k) / size));
    this.spareRe = new Float64Array(size);
    this.spareIm = new Float64Array(size);
  }

  /** X[k] = sum of x[i] exp(-j 2 pi i k / n), in place. */
  forward(re: Float64Array, im: Float64Array): void {
    let xr = re;
    let xi = im;
    let yr = this.spareRe;
    let yi = this.spareIm;
    let stride = 1;
    for (const p of this.factors) {
      if (p === 4) this.radix4(xr, xi, yr, yi, stride);
      else if (p === 5) this.radix5(xr, xi, yr, yi, stride);
      else this.radix(p, xr, xi, yr, yi, stride);
      stride *= p;
      [xr, yr] = [yr, xr];
      [xi, yi] = [yi, xi];
    }
    if (xr !== re) {
      re.set(xr);
      im.set(xi);
    }
  }

  private radix4(
    xr: Float64Array,
    xi: Float64Array,
    yr: Float64Array,
    yi: Float64Array,
    stride: number,
  ): void {
    const { size, cos, sin } = this;
    const m = size / (4 * stride);
    const hop = stride * m;
    for (let k = 0; k < m; k++) {
      const w = k * stride;
      const c1 = cos[w];
      const s1 = sin[w];
      const c2 = cos[2 * w];
      const s2 = sin[2 * w];
      const c3 = cos[3 * w];
      const s3 = sin[3 * w];
      let to = 4 * stride * k;
      for (let a = stride * k, end = a + stride; a < end; a++, to++) {
        const b = a + hop;
        const c = b + hop;
        const d = c + hop;
        const pr = xr[a] + xr[c];
        const pi = xi[a] + xi[c];
        const mr = xr[a] - xr[c];
        const mi = xi[a] - xi[c];
        const qr = xr[b] + xr[d];
        const qi = xi[b] + xi[d];
        const nr = xr[b] - xr[d];
        const ni = xi[b] - xi[d];
        yr[to] = pr + qr;
        yi[to] = pi + qi;
        let r = mr + ni;
        let i = mi - nr;
        yr[to + stride] = r * c1 - i * s1;
        yi[to + stride] = r * s1 + i * c1;
        r = pr - qr;
        i = pi - qi;
        yr[to + 2 * stride] = r * c2 - i * s2;
        yi[to + 2 * stride] = r * s2 + i * c2;
        r = mr - ni;
        i = mi + nr;
        yr[to + 3 * stride] = r * c3 - i * s3;
        yi[to + 3 * stride] = r * s3 + i * c3;
      }
    }
  }

  private radix5(
    xr: Float64Array,
    xi: Float64Array,
    yr: Float64Array,
    yi: Float64Array,
    stride: number,
  ): void {
    const { size, cos, sin } = this;
    const m = size / (5 * stride);
    const hop = stride * m;
    const u1 = Math.cos((2 * Math.PI) / 5);
    const u2 = Math.cos((4 * Math.PI) / 5);
    const v1 = Math.sin((2 * Math.PI) / 5);
    const v2 = Math.sin((4 * Math.PI) / 5);
    for (let k = 0; k < m; k++) {
      const w = k * stride;
      const c1 = cos[w];
      const s1 = sin[w];
      const c2 = cos[2 * w];
      const s2 = sin[2 * w];
      const c3 = cos[3 * w];
      const s3 = sin[3 * w];
      const c4 = cos[4 * w];
      const s4 = sin[4 * w];
      let to = 5 * stride * k;
      for (let a = stride * k, end = a + stride; a < end; a++, to++) {
        const b = a + hop;
        const c = b + hop;
        const d = c + hop;
        const e = d + hop;
        const pr = xr[b] + xr[e];
        const pi = xi[b] + xi[e];
        const mr = xr[b] - xr[e];
        const mi = xi[b] - xi[e];
        const qr = xr[c] + xr[d];
        const qi = xi[c] + xi[d];
        const nr = xr[c] - xr[d];
        const ni = xi[c] - xi[d];
        yr[to] = xr[a] + pr + qr;
        yi[to] = xi[a] + pi + qi;
        const ar = xr[a] + u1 * pr + u2 * qr;
        const ai = xi[a] + u1 * pi + u2 * qi;
        const br = v1 * mi + v2 * ni;
        const bi = -(v1 * mr + v2 * nr);
        const er = xr[a] + u2 * pr + u1 * qr;
        const ei = xi[a] + u2 * pi + u1 * qi;
        const fr = v2 * mi - v1 * ni;
        const fi = -(v2 * mr - v1 * nr);
        let r = ar + br;
        let i = ai + bi;
        yr[to + stride] = r * c1 - i * s1;
        yi[to + stride] = r * s1 + i * c1;
        r = er + fr;
        i = ei + fi;
        yr[to + 2 * stride] = r * c2 - i * s2;
        yi[to + 2 * stride] = r * s2 + i * c2;
        r = er - fr;
        i = ei - fi;
        yr[to + 3 * stride] = r * c3 - i * s3;
        yi[to + 3 * stride] = r * s3 + i * c3;
        r = ar - br;
        i = ai - bi;
        yr[to + 4 * stride] = r * c4 - i * s4;
        yi[to + 4 * stride] = r * s4 + i * c4;
      }
    }
  }

  /** Any other factor, by definition. */
  private radix(
    p: number,
    xr: Float64Array,
    xi: Float64Array,
    yr: Float64Array,
    yi: Float64Array,
    stride: number,
  ): void {
    const { size, cos, sin } = this;
    const m = size / (p * stride);
    const hop = stride * m;
    for (let k = 0; k < m; k++) {
      for (let r = 0; r < p; r++) {
        const to = stride * (p * k + r);
        for (let q = 0; q < stride; q++) {
          let sumRe = 0;
          let sumIm = 0;
          for (let j = 0; j < p; j++) {
            const e = ((j * r) % p) * (size / p);
            const at = stride * k + q + j * hop;
            sumRe += xr[at] * cos[e] - xi[at] * sin[e];
            sumIm += xr[at] * sin[e] + xi[at] * cos[e];
          }
          const w = k * r * stride;
          yr[to + q] = sumRe * cos[w] - sumIm * sin[w];
          yi[to + q] = sumRe * sin[w] + sumIm * cos[w];
        }
      }
    }
  }
}
