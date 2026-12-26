import type { SweepKind } from '../workers/sweep';

export type Marker = 'square' | 'triangle' | 'diamond' | 'circle' | 'cross' | 'star';

export interface DetectorInfo {
  kind: SweepKind;
  name: string;
  /** CSS custom property that holds its colour. */
  color: string;
  marker: Marker;
  summary: string;
}

export const DETECTORS: readonly DetectorInfo[] = [
  {
    kind: 'mf',
    name: 'Matched filter',
    color: '--mf',
    marker: 'square',
    summary: 'Correlates with one code and ignores everybody else.',
  },
  {
    kind: 'decorrelator',
    name: 'Decorrelator',
    color: '--decorrelator',
    marker: 'triangle',
    summary: 'Inverts R: no interference left, but more noise.',
  },
  {
    kind: 'mmse',
    name: 'MMSE',
    color: '--mmse',
    marker: 'diamond',
    summary: 'The linear trade-off between interference and noise.',
  },
  {
    kind: 'sic',
    name: 'SIC',
    color: '--sic',
    marker: 'circle',
    summary: 'Decides the strongest user, subtracts it, repeats.',
  },
  {
    kind: 'ml',
    name: 'Optimal (ML)',
    color: '--ml',
    marker: 'cross',
    summary: 'Tries all 2^K bit combinations and keeps the most likely.',
  },
  {
    kind: 'nn',
    name: 'Neural network',
    color: '--nn',
    marker: 'star',
    summary: 'Learns to decide from simulated examples of this one link.',
  },
];

export const detectorInfo = (kind: SweepKind): DetectorInfo =>
  DETECTORS.find((d) => d.kind === kind)!;
