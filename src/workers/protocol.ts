import type { LinkConfig } from '../core/link';
import type { NeuralModel } from '../core/nn/trainer';
import type { SweepPoint, SweepRequest } from './sweep';
import type { TheoryPoint } from './theory';

export type ToSimulator =
  | { type: 'sweep'; job: number; request: SweepRequest; theoryEbN0Db: number[] }
  | { type: 'cancel' };

export type FromSimulator =
  | { type: 'theory'; job: number; points: TheoryPoint[] }
  | { type: 'point'; job: number; point: SweepPoint }
  | { type: 'done'; job: number }
  | { type: 'error'; job: number; message: string };

export type ToTrainer =
  /** Starts from new weights. */
  { type: 'train'; job: number; link: LinkConfig } | { type: 'pause' } | { type: 'resume' };

export type FromTrainer =
  | {
      type: 'progress';
      job: number;
      step: number;
      /** Mean loss of each group of LOSS_EVERY steps since the last message. */
      losses: number[];
    }
  /** Quick check of the network as it is now: few bits, wide intervals. */
  | { type: 'snapshot'; job: number; points: SweepPoint[] }
  | { type: 'paused'; job: number; done: boolean; model: NeuralModel }
  | { type: 'error'; job: number; message: string };

/** Training steps averaged into one point of the loss curve. */
export const LOSS_EVERY = 20;
