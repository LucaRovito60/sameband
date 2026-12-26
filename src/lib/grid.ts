import { EBN0_RANGE } from './state';

const range = (min: number, max: number, step: number) =>
  Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);

/** Simulated grid and (denser) theory grid. */
export const SIMULATED_DB = range(EBN0_RANGE.min, EBN0_RANGE.max, 1);
export const THEORY_DB = range(EBN0_RANGE.min, EBN0_RANGE.max, 0.5);

export const MIN_ERRORS = 100;
export const MIN_BITS = 20_000;
export const MAX_BITS = 1_000_000;
