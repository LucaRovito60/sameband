export interface Interval {
  low: number;
  high: number;
}

/** 99.99% two-sided normal quantile, used wherever many comparisons are made at once. */
export const Z_9999 = 3.891;
/** 95% two-sided normal quantile, used for the error bars on screen. */
export const Z_95 = 1.96;

/** Wilson score interval for a proportion estimated as errors / trials. */
export function wilsonInterval(errors: number, trials: number, z: number): Interval {
  if (trials === 0) return { low: 0, high: 1 };
  const z2 = z * z;
  const centre = (errors + z2 / 2) / (trials + z2);
  const half = (z / (trials + z2)) * Math.sqrt((errors * (trials - errors)) / trials + z2 / 4);
  return {
    low: errors === 0 ? 0 : Math.max(0, centre - half),
    high: errors === trials ? 1 : Math.min(1, centre + half),
  };
}
