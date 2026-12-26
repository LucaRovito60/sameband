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
