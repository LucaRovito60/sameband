import type { Peak, Samples, SearchOptions } from '../core/gps/acquisition';
import type { Prompt } from '../core/gps/message';
import type { Lock } from '../core/gps/tracking';

/** A satellite, 1 to 32, or one of the codes nobody uses: u0, u1... */
export type CodeName = number | `u${number}`;

/** Heights of the correlation on the grid the page draws, for each code period added. */
export interface Growth {
  rows: number;
  columns: number;
  frames: Float32Array[];
}

/** A `Match` reduced to the columns of a plot. */
export interface Drawn {
  levelDb: number;
  codePhaseSamples: number;
  heights: Float32Array;
}

/** One request at a time per worker; answers carry the id of the request. */
export type GpsRequest =
  | { type: 'load'; samples: Samples; options: SearchOptions }
  | { type: 'search'; code: CodeName; columns?: number }
  | { type: 'growth'; code: CodeName; columns: number }
  | { type: 'refine'; code: CodeName; peak: Peak; maxPeriods?: number }
  | { type: 'cancel'; code: CodeName; peak: Peak }
  | { type: 'follow'; code: CodeName; peak: Peak }
  | {
      type: 'bury';
      codes: CodeName[];
      dopplerHz: number;
      noiseDb: number;
      seed: number;
      columns: number;
    };

export interface GpsAnswers {
  load: null;
  /** The heights only if `columns` was given. */
  search: { peak: Peak; heights?: Float32Array };
  growth: Growth;
  refine: Lock;
  cancel: Samples;
  follow: Prompt;
  /** For each code, after each code period. */
  bury: Drawn[][];
}

export type ToGps = GpsRequest & { id: number };
export type FromGps = { id: number; answer?: unknown; error?: string };
