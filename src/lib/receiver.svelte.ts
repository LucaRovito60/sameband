import {
  DEFAULT_SEARCH,
  MARGIN_DB,
  type Peak,
  type Samples,
  type SearchOptions,
} from '../core/gps/acquisition';
import { SATELLITES, unusedCodes } from '../core/gps/cacode';
import type { CodeName, FromGps, GpsAnswers, GpsRequest, ToGps } from '../workers/gps';

const UNUSED: CodeName[] = unusedCodes().map((_, i) => `u${i}` as const);
const PRNS: CodeName[] = Array.from({ length: SATELLITES }, (_, i) => i + 1);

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

/** One recording and what has been found in it. */
export class Receiver {
  peaks = $state.raw<Partial<Record<CodeName, Peak>>>({});
  searching = $state(false);
  readonly options: SearchOptions;
  private readonly pool = new Pool();
  private samples: Samples | null = null;

  constructor(options: SearchOptions = DEFAULT_SEARCH) {
    this.options = options;
  }

  async open(samples: Samples): Promise<void> {
    this.samples = samples;
    this.peaks = {};
    await this.pool.load(samples, this.options);
  }

  get isOpen(): boolean {
    return this.samples !== null;
  }

  ask<T extends GpsRequest>(request: T): Promise<GpsAnswers[T['type']]> {
    return this.pool.ask(request);
  }

  /** The unused codes first: they set the bar for the satellites. */
  async searchAll(): Promise<void> {
    this.searching = true;
    try {
      const one = async (code: CodeName) => {
        const peak = await this.pool.ask({ type: 'search', code });
        this.peaks = { ...this.peaks, [code]: peak };
      };
      await Promise.all(UNUSED.map(one));
      await Promise.all(PRNS.map(one));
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

  /** The best that chance does with codes nobody sends, or null until all are tried. */
  readonly chanceDb = $derived.by(() => {
    const values = UNUSED.map((u) => this.peaks[u]?.peakToMedianDb);
    return values.every((v) => v !== undefined) ? Math.max(...values) : null;
  });
  readonly barDb = $derived(this.chanceDb === null ? null : this.chanceDb + MARGIN_DB);

  readonly found = $derived.by(() => {
    const bar = this.barDb;
    if (bar === null) return [];
    return Array.from({ length: SATELLITES }, (_, i) => i + 1)
      .filter((prn) => (this.peaks[prn]?.peakToMedianDb ?? -1) > bar)
      .sort((a, b) => this.peaks[b]!.peakToMedianDb - this.peaks[a]!.peakToMedianDb);
  });

  readonly tried = $derived(
    Array.from({ length: SATELLITES }, (_, i) => i + 1).filter((prn) => this.peaks[prn]).length,
  );

  destroy(): void {
    this.pool.destroy();
  }
}
