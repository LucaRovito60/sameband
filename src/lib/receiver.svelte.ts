import {
  DEFAULT_SEARCH,
  DOPPLER_STEP_HZ,
  MARGIN_DB,
  type Peak,
  type Samples,
  type SearchOptions,
} from '../core/gps/acquisition';
import { SATELLITES, unusedCodes } from '../core/gps/cacode';
import type { CodeName, FromGps, GpsAnswers, GpsRequest, ToGps } from '../workers/gps';

export const UNUSED: CodeName[] = unusedCodes().map((_, i) => `u${i}` as const);
export const PRNS: number[] = Array.from({ length: SATELLITES }, (_, i) => i + 1);

/** A few workers with the same recording: each code is searched by the first one free. */
class Pool {
  private readonly workers: Worker[];
  private readonly free: Worker[];
  private readonly waiting: ((worker: Worker) => void)[] = [];
  private readonly answers = new Map<
    number,
    { resolve: (answer: unknown) => void; reject: (error: Error) => void }
  >();
  private id = 0;

  constructor() {
    const count = Math.min(4, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
    this.workers = Array.from({ length: count }, () => {
      const worker = new Worker(new URL('../workers/gps.worker.ts', import.meta.url), {
        type: 'module',
      });
      worker.onmessage = ({ data }: MessageEvent<FromGps>) => {
        const wait = this.answers.get(data.id);
        this.answers.delete(data.id);
        if (data.error === undefined) wait?.resolve(data.answer);
        else wait?.reject(new Error(data.error));
      };
      worker.onerror = () => {
        for (const wait of this.answers.values()) wait.reject(new Error('The computation stopped'));
        this.answers.clear();
      };
      return worker;
    });
    this.free = [...this.workers];
  }

  private send<T extends GpsRequest>(worker: Worker, request: T): Promise<GpsAnswers[T['type']]> {
    const id = ++this.id;
    return new Promise((resolve, reject) => {
      this.answers.set(id, { resolve: resolve as (answer: unknown) => void, reject });
      worker.postMessage({ ...request, id } satisfies ToGps);
    });
  }

  async load(samples: Samples, options: SearchOptions): Promise<void> {
    await Promise.all(this.workers.map((w) => this.send(w, { type: 'load', samples, options })));
  }

  async ask<T extends GpsRequest>(request: T): Promise<GpsAnswers[T['type']]> {
    const worker =
      this.free.pop() ?? (await new Promise<Worker>((resolve) => this.waiting.push(resolve)));
    try {
      return await this.send(worker, request);
    } finally {
      const next = this.waiting.shift();
      if (next) next(worker);
      else this.free.push(worker);
    }
  }

  destroy(): void {
    this.workers.forEach((w) => w.terminate());
  }
}

/** Columns of the grids that the plots show. */
export const COLUMNS = 360;

/** One recording and what has been found in it. */
export class Receiver {
  peaks = $state.raw<Partial<Record<CodeName, Peak>>>({});
  searching = $state(false);
  readonly options: SearchOptions;
  /** The grid of every code searched. */
  // eslint-disable-next-line svelte/prefer-svelte-reactivity -- read only after `peaks` changes
  readonly heights = new Map<CodeName, Float32Array>();
  private readonly pool = new Pool();
  private samples = $state.raw<Samples | null>(null);

  constructor(options: SearchOptions = DEFAULT_SEARCH) {
    this.options = options;
  }

  async open(samples: Samples): Promise<void> {
    this.samples = samples;
    this.peaks = {};
    this.heights.clear();
    await this.pool.load(samples, this.options);
  }

  get isOpen(): boolean {
    return this.samples !== null;
  }

  get rows(): number {
    return (2 * this.options.maxDopplerHz) / DOPPLER_STEP_HZ + 1;
  }

  /** Where a peak falls in the grids. */
  place({ dopplerHz, codePhaseSamples }: Peak): { row: number; column: number } {
    const periodSamples = this.samples!.sampleRateHz / 1000;
    return {
      row: Math.round((dopplerHz + this.options.maxDopplerHz) / DOPPLER_STEP_HZ),
      column: Math.floor((codePhaseSamples * COLUMNS) / periodSamples),
    };
  }

  /** The highest match of any of these codes, everywhere in the grid. */
  together(prns: readonly CodeName[]): Float32Array {
    const all = prns.map((prn) => this.heights.get(prn)!).filter(Boolean);
    return new Float32Array(this.rows * COLUMNS).map((_, i) =>
      all.reduce((top, h) => Math.max(top, h[i]), 0),
    );
  }

  async search(code: CodeName): Promise<Peak> {
    const known = this.peaks[code];
    if (known) return known;
    const { peak, heights } = await this.pool.ask({ type: 'search', code, columns: COLUMNS });
    this.heights.set(code, heights!);
    this.peaks = { ...this.peaks, [code]: peak };
    return peak;
  }

  ask<T extends GpsRequest>(request: T): Promise<GpsAnswers[T['type']]> {
    return this.pool.ask(request);
  }

  /** The unused codes first: they set the bar for the satellites. */
  async searchAll(): Promise<void> {
    this.searching = true;
    try {
      await Promise.all(UNUSED.map((code) => this.search(code)));
      await Promise.all(PRNS.map((code) => this.search(code)));
    } finally {
      this.searching = false;
    }
  }

  /** Subtracts a satellite from the recording, then forgets the results: they are no longer true. */
  async remove(prn: number): Promise<void> {
    const peak = this.peaks[prn];
    if (!peak) return;
    const left = await this.pool.ask({ type: 'cancel', code: prn, peak });
    await this.open(left);
  }

  /** Codes tried so far, unused ones included. */
  readonly progress = $derived(Object.keys(this.peaks).length / (PRNS.length + UNUSED.length));

  /** The best that chance does with codes nobody sends, or null until all are tried. */
  readonly chanceDb = $derived.by(() => {
    const values = UNUSED.map((u) => this.peaks[u]?.peakToMedianDb);
    return values.every((v) => v !== undefined) ? Math.max(...values) : null;
  });
  readonly barDb = $derived(this.chanceDb === null ? null : this.chanceDb + MARGIN_DB);

  readonly found = $derived.by(() => {
    const bar = this.barDb;
    if (bar === null) return [];
    return PRNS.filter((prn) => (this.peaks[prn]?.peakToMedianDb ?? -1) > bar).sort(
      (a, b) => this.peaks[b]!.peakToMedianDb - this.peaks[a]!.peakToMedianDb,
    );
  });

  readonly tried = $derived(PRNS.filter((prn) => this.peaks[prn]).length);

  destroy(): void {
    this.pool.destroy();
  }
}
