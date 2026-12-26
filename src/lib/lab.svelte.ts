import { buildLink, type LinkConfig } from '../core/link';
import { sigmaFromEbN0Db } from '../core/theory';
import type { FromSimulator, ToSimulator } from '../workers/protocol';
import {
  unavailableReason,
  type SweepKind,
  type SweepPoint,
  type BerEstimate,
} from '../workers/sweep';
import type { TheoryPoint } from '../workers/theory';
import { DETECTORS, type DetectorInfo } from './detectors';
import { MAX_BITS, MIN_BITS, MIN_ERRORS, SIMULATED_DB, THEORY_DB } from './grid';
import { NeuralLab } from './neural.svelte';
import { DEFAULT_STATE, normalizeState, type LabState } from './state';

export type SweepStatus = 'idle' | 'running' | 'done' | 'stopped' | 'failed';

/** The state of the lab, everything derived from it, and the sweep running in the worker. */
export class Lab {
  state = $state.raw<LabState>(DEFAULT_STATE);
  /** The detectors the current scene is about. */
  offered = $state.raw<readonly DetectorInfo[]>(DETECTORS);
  hidden = $state.raw<ReadonlySet<SweepKind>>(new Set());

  linkConfig = $derived.by((): LinkConfig => {
    const link: LinkConfig & { ebN0Db?: number } = { ...this.state };
    delete link.ebN0Db;
    return link;
  });
  link = $derived(buildLink(this.linkConfig));
  sigma = $derived(sigmaFromEbN0Db(this.state.ebN0Db));
  unavailable = $derived(
    new Map(
      DETECTORS.map(({ kind }) => [
        kind,
        kind === 'nn' && !this.neural.hasResults
          ? 'Train the network first.'
          : unavailableReason(kind, this.link),
      ]),
    ),
  );
  visible = $derived(
    this.offered.filter(
      ({ kind }) => !this.hidden.has(kind) && this.unavailable.get(kind) === null,
    ),
  );

  readonly neural = new NeuralLab();

  theory = $state.raw<TheoryPoint[]>([]);
  points = $state.raw<ReadonlyMap<number, SweepPoint>>(new Map());
  status = $state<SweepStatus>('idle');
  error = $state('');
  finishedPoints = $derived(
    [...this.points.values()].filter((p) => p.estimates.every((e) => e.done)).length,
  );
  totalPoints = $state(0);

  /** Eb/N0 values with at least one simulated result. */
  simulatedDb = $derived([...new Set([...this.points.keys(), ...this.neural.points.keys()])]);

  currentTheory = $derived(this.theory.find((p) => p.ebN0Db === this.state.ebN0Db));

  estimate(ebN0Db: number, kind: SweepKind): BerEstimate | undefined {
    const points = kind === 'nn' ? this.neural.points : this.points;
    return points.get(ebN0Db)?.estimates.find((e) => e.detector === kind);
  }

  private worker: Worker | null = null;
  private job = 0;
  private timer: ReturnType<typeof setTimeout> | undefined;
  /** The link the results on screen belong to. */
  private resultsKey = '';

  constructor() {
    this.neural.onModel = () => this.neural.evaluate(this.linkConfig, this.state.ebN0Db);
  }

  /** Replaces the whole state, including a jammer or delay the new one does not have. */
  open(state: LabState): void {
    this.state = normalizeState(state);
    this.scheduleSweep();
  }

  update(change: Partial<LabState>): void {
    this.state = normalizeState({ ...this.state, ...change });
    this.scheduleSweep();
  }

  toggle(kind: SweepKind): void {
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
      this.neural.reset();
      this.points = new Map();
      this.theory = [];
    }
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.startSweep(), delay);
  }

  startSweep(): void {
    clearTimeout(this.timer);
    this.neural.evaluate(this.linkConfig, this.state.ebN0Db);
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
        detectors: DETECTORS.map((d) => d.kind).filter((kind) => kind !== 'nn'),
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
    this.neural.destroy();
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
