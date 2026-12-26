import type { DetectorKind } from '../core/detectors';
import { buildLink, type LinkConfig } from '../core/link';
import { sigmaFromEbN0Db } from '../core/theory';
import type { FromSimulator, ToSimulator } from '../workers/protocol';
import { unavailableReason, type SweepPoint } from '../workers/sweep';
import type { TheoryPoint } from '../workers/theory';
import { DETECTORS } from './detectors';
import { DEFAULT_STATE, EBN0_RANGE, normalizeState, type LabState } from './state';

const range = (min: number, max: number, step: number) =>
  Array.from({ length: Math.round((max - min) / step) + 1 }, (_, i) => min + i * step);

/** Simulated grid and (denser) theory grid. */
const SIMULATED_DB = range(EBN0_RANGE.min, EBN0_RANGE.max, 1);
const THEORY_DB = range(EBN0_RANGE.min, EBN0_RANGE.max, 0.5);

export const MIN_ERRORS = 100;
export const MIN_BITS = 20_000;
export const MAX_BITS = 1_000_000;

export type SweepStatus = 'idle' | 'running' | 'done' | 'stopped' | 'failed';

/** The state of the lab, everything derived from it, and the sweep running in the worker. */
export class Lab {
  state = $state.raw<LabState>(DEFAULT_STATE);
  hidden = $state.raw<ReadonlySet<DetectorKind>>(new Set());

  linkConfig = $derived.by((): LinkConfig => {
    const { family, nChips, amplitudesDb, seed } = this.state;
    return { family, nChips, amplitudesDb, seed };
  });
  link = $derived(buildLink(this.linkConfig));
  sigma = $derived(sigmaFromEbN0Db(this.state.ebN0Db));
  unavailable = $derived(
    new Map(DETECTORS.map(({ kind }) => [kind, unavailableReason(kind, this.link)] as const)),
  );
  visible = $derived(
    DETECTORS.filter(({ kind }) => !this.hidden.has(kind) && this.unavailable.get(kind) === null),
  );

  theory = $state.raw<TheoryPoint[]>([]);
  points = $state.raw<ReadonlyMap<number, SweepPoint>>(new Map());
  status = $state<SweepStatus>('idle');
  error = $state('');
  finishedPoints = $derived(
    [...this.points.values()].filter((p) => p.estimates.every((e) => e.done)).length,
  );
  totalPoints = $state(0);

  /** Simulated and theoretical values at the Eb/N0 selected now. */
  current = $derived(this.points.get(this.state.ebN0Db));
  currentTheory = $derived(this.theory.find((p) => p.ebN0Db === this.state.ebN0Db));

  private worker: Worker | null = null;
  private job = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The link the results on screen belong to. */
  private resultsKey = '';

  update(change: Partial<LabState>): void {
    this.state = normalizeState({ ...this.state, ...change });
    this.scheduleSweep();
  }

  toggle(kind: DetectorKind): void {
    const hidden = new Set(this.hidden);
    if (!hidden.delete(kind)) hidden.add(kind);
    this.hidden = hidden;
  }

  /** Waits for the controls to settle, then simulates. Results already valid are kept. */
  scheduleSweep(delay = 250): void {
    const key = JSON.stringify(this.linkConfig);
    if (key !== this.resultsKey) {
      this.resultsKey = key;
      this.cancelJob();
      this.points = new Map();
      this.theory = [];
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.startSweep(), delay);
  }

  startSweep(): void {
    clearTimeout(this.timer);
    const wanted = [this.state.ebN0Db, ...SIMULATED_DB.filter((db) => db !== this.state.ebN0Db)];
    const missing = wanted.filter((db) => !this.points.get(db)?.estimates.every((e) => e.done));
    this.totalPoints = this.points.size + missing.filter((db) => !this.points.has(db)).length;
    if (missing.length === 0) {
      this.status = 'done';
      return;
    }
    this.job++;
    this.status = 'running';
    this.error = '';
    this.send({
      type: 'sweep',
      job: this.job,
      theoryEbN0Db: THEORY_DB,
      request: {
        link: this.linkConfig,
        detectors: DETECTORS.map((d) => d.kind),
        ebN0Db: missing,
        minErrors: MIN_ERRORS,
        minBits: MIN_BITS,
        maxBits: MAX_BITS,
      },
    });
  }

  stopSweep(): void {
    clearTimeout(this.timer);
    this.cancelJob();
    this.status = 'stopped';
  }

  destroy(): void {
    clearTimeout(this.timer);
    this.worker?.terminate();
    this.worker = null;
  }

  private cancelJob(): void {
    this.job++;
    if (this.worker) this.send({ type: 'cancel' });
  }

  private send(message: ToSimulator): void {
    if (!this.worker) {
      this.worker = new Worker(new URL('../workers/simulator.worker.ts', import.meta.url), {
        type: 'module',
      });
      this.worker.onmessage = ({ data }: MessageEvent<FromSimulator>) => this.receive(data);
      this.worker.onerror = (event) => this.fail(event.message || 'the simulator did not load');
    }
    this.worker.postMessage(message);
  }

  private receive(message: FromSimulator): void {
    if (message.job !== this.job) return;
    if (message.type === 'theory') this.theory = message.points;
    else if (message.type === 'point') {
      this.points = new Map(this.points).set(message.point.ebN0Db, message.point);
    } else if (message.type === 'done') this.status = 'done';
    else this.fail(message.message);
  }

  private fail(reason: string): void {
    this.status = 'failed';
    this.error = reason;
  }
}
