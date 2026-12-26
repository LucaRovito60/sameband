import type { LinkConfig } from '../core/link';
import { TRAINING, type NeuralModel } from '../core/nn/trainer';
import type { FromSimulator, FromTrainer, ToSimulator, ToTrainer } from '../workers/protocol';
import type { SweepPoint } from '../workers/sweep';
import { MAX_BITS, MIN_BITS, MIN_ERRORS, SIMULATED_DB } from './grid';

export type TrainingStatus = 'untrained' | 'training' | 'paused' | 'trained' | 'failed';

/** Trains the network in one worker and measures its error rate in another. */
export class NeuralLab {
  status = $state<TrainingStatus>('untrained');
  step = $state(0);
  losses = $state.raw<number[]>([]);
  points = $state.raw<ReadonlyMap<number, SweepPoint>>(new Map());
  error = $state('');
  /** True when a trained network was dropped because the link changed. */
  outdated = $state(false);
  hasResults = $derived(this.points.size > 0);
  readonly totalSteps = TRAINING.steps;

  private model: NeuralModel | null = null;
  private trainer: Worker | null = null;
  private simulator: Worker | null = null;
  private trainingJob = 0;
  private evaluationJob = 0;

  train(link: LinkConfig): void {
    this.reset();
    this.outdated = false;
    this.status = 'training';
    this.toTrainer({ type: 'train', job: this.trainingJob, link });
  }

  pause(): void {
    if (this.status === 'training') this.toTrainer({ type: 'pause' });
  }

  resume(): void {
    if (this.status !== 'paused') return;
    this.stopEvaluation();
    this.status = 'training';
    this.toTrainer({ type: 'resume' });
  }

  reset(): void {
    this.outdated = this.step > 0;
    this.trainingJob++;
    this.trainer?.terminate();
    this.trainer = null;
    this.stopEvaluation();
    this.model = null;
    this.step = 0;
    this.losses = [];
    this.points = new Map();
    this.status = 'untrained';
    this.error = '';
  }

  /** Full Monte Carlo of the current network, on the same received signals as the other detectors. */
  evaluate(link: LinkConfig, ebN0Db: number): void {
    if (!this.model || this.status === 'training') return;
    const wanted = [ebN0Db, ...SIMULATED_DB.filter((db) => db !== ebN0Db)];
    const missing = wanted.filter((db) => !this.points.get(db)?.estimates[0].done);
    if (missing.length === 0) return;
    this.simulator ??= this.listen(
      new Worker(new URL('../workers/simulator.worker.ts', import.meta.url), { type: 'module' }),
    );
    const message: ToSimulator = {
      type: 'sweep',
      job: ++this.evaluationJob,
      theoryEbN0Db: [],
      request: {
        link,
        detectors: ['nn'],
        model: this.model,
        ebN0Db: missing,
        minErrors: MIN_ERRORS,
        minBits: MIN_BITS,
        maxBits: MAX_BITS,
      },
    };
    this.simulator.postMessage(message);
  }

  destroy(): void {
    this.trainer?.terminate();
    this.simulator?.terminate();
  }

  /** Called when training pauses or ends; set by the lab, which knows the link and the Eb/N0. */
  onModel: () => void = () => {};

  private stopEvaluation(): void {
    this.evaluationJob++;
    this.simulator?.terminate();
    this.simulator = null;
  }

  private toTrainer(message: ToTrainer): void {
    this.trainer ??= this.listen(
      new Worker(new URL('../workers/trainer.worker.ts', import.meta.url), { type: 'module' }),
    );
    this.trainer.postMessage(message);
  }

  private listen(worker: Worker): Worker {
    worker.onmessage = ({ data }: MessageEvent<FromTrainer | FromSimulator>) => {
      const expected = worker === this.trainer ? this.trainingJob : this.evaluationJob;
      if (data.job === expected) this.receive(data);
    };
    worker.onerror = (event) => this.fail(event.message || 'the worker did not load');
    return worker;
  }

  private receive(message: FromTrainer | FromSimulator): void {
    switch (message.type) {
      case 'progress':
        this.step = message.step;
        this.losses = [...this.losses, ...message.losses];
        break;
      case 'snapshot':
        this.points = new Map(message.points.map((p) => [p.ebN0Db, p]));
        break;
      case 'paused':
        this.model = message.model;
        this.status = message.done ? 'trained' : 'paused';
        // The quick checks made on the way describe earlier weights.
        this.points = new Map();
        this.onModel();
        break;
      case 'point':
        this.points = new Map(this.points).set(message.point.ebN0Db, message.point);
        break;
      case 'error':
        this.fail(message.message);
        break;
    }
  }

  private fail(reason: string): void {
    this.status = 'failed';
    this.error = reason;
  }
}
