import { buildLink, type LinkConfig } from '../core/link';
import { Trainer } from '../core/nn/trainer';
import { LOSS_EVERY, type FromTrainer, type ToTrainer } from './protocol';
import { runSweep, type SweepPoint } from './sweep';

const SNAPSHOT_EVERY = 250;
const SNAPSHOT_BITS = 4000;
const SNAPSHOT_DB = [0, 1, 2, 3, 4, 5, 6, 7, 8];

let trainer: Trainer | null = null;
let link: LinkConfig;
let job = 0;
let running = false;

const post = (message: FromTrainer) => self.postMessage(message);
const pause = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

async function snapshot(current: Trainer): Promise<void> {
  const points: SweepPoint[] = [];
  await runSweep(
    {
      link,
      detectors: ['nn'],
      model: current.model,
      ebN0Db: SNAPSHOT_DB,
      minErrors: Infinity,
      minBits: 0,
      maxBits: SNAPSHOT_BITS,
    },
    (point) => {
      if (point.estimates[0].done) points.push(point);
    },
  );
  post({ type: 'snapshot', job, points });
}

async function run(current: Trainer): Promise<void> {
  running = true;
  let losses: number[] = [];
  let lastPost = performance.now();
  while (running && trainer === current && !current.done) {
    let sum = 0;
    for (let i = 0; i < LOSS_EVERY; i++) sum += current.trainStep();
    losses.push(sum / LOSS_EVERY);
    // LOSS_EVERY divides neither interval exactly, so compare the quotients.
    const { step } = current;
    if (Math.floor(step / SNAPSHOT_EVERY) > Math.floor((step - LOSS_EVERY) / SNAPSHOT_EVERY)) {
      await snapshot(current);
    }
    if (performance.now() - lastPost > 100 || current.done) {
      post({ type: 'progress', job, step, losses });
      losses = [];
      lastPost = performance.now();
      await pause();
    }
  }
  if (trainer !== current) return;
  running = false;
  if (losses.length > 0) post({ type: 'progress', job, step: current.step, losses });
  post({ type: 'paused', job, done: current.done, model: current.model });
}

self.onmessage = async ({ data }: MessageEvent<ToTrainer>) => {
  if (data.type === 'pause') {
    running = false;
    return;
  }
  try {
    if (data.type === 'train') {
      ({ job, link } = data);
      trainer = new Trainer(buildLink(link), link.seed);
      await run(trainer);
    } else if (trainer && !running) await run(trainer);
  } catch (error) {
    post({ type: 'error', job, message: error instanceof Error ? error.message : String(error) });
  }
};
