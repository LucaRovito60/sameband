import type { SweepPoint, SweepRequest } from './sweep';

export type ToSimulator =
  { type: 'sweep'; job: number; request: SweepRequest } | { type: 'cancel' };

export type FromSimulator =
  | { type: 'point'; job: number; point: SweepPoint }
  | { type: 'done'; job: number }
  | { type: 'error'; job: number; message: string };
