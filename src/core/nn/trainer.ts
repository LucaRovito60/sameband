import { drawBits, matchedFilterBank, receive } from '../channel';
import type { Detector } from '../detectors';
import { log } from '../elementary';
import { STREAM, type Link } from '../link';
import { Rng } from '../rng';
import { sigmaFromEbN0Db } from '../theory';
import { Adam } from './adam';
import {
  backward,
  createActivations,
  createMlp,
  crossEntropy,
  forward,
  type Activations,
  type Mlp,
} from './mlp';

/** A trained detector: the network plus the fixed scaling of its inputs. */
export interface NeuralModel {
  net: Mlp;
  /** Input k is y_k * inputScale[k]: unit average power, measured on the first samples. */
  inputScale: Float64Array;
}

export interface TrainingConfig {
  hidden: number[];
  steps: number;
  batchSize: number;
  learningRate: number;
  /** Each training sample draws its Eb/N0 (user 1) uniformly in this range. */
  ebN0DbRange: readonly [number, number];
}

export const TRAINING: TrainingConfig = {
  hidden: [32, 32],
  steps: 4000,
  batchSize: 256,
  learningRate: 4e-3,
  ebN0DbRange: [0, 10],
};

const SCALING_SAMPLES = 1000;

/** Trains on fresh simulated bits: no sample is ever used twice, so there is nothing to overfit. */
export class Trainer {
  readonly model: NeuralModel;
  step = 0;
  private readonly rng: Rng;
  private readonly adam: Adam;
  private readonly gradient: Float64Array;
  private readonly activations: Activations;
  private readonly deltas: Activations;
  private readonly bits: Int8Array;
  private readonly r: Float64Array;
  private readonly y: Float64Array;

  constructor(
    private readonly link: Link,
    seed: number,
    readonly config: TrainingConfig = TRAINING,
  ) {
    const nUsers = link.s.cols;
    const net = createMlp([nUsers, ...config.hidden, nUsers], new Rng(seed, STREAM.weights));
    const inputScale = new Float64Array(nUsers).fill(1);
    this.model = { net, inputScale };
    this.rng = new Rng(seed, STREAM.training);
    this.adam = new Adam(net.params.length);
    this.gradient = new Float64Array(net.params.length);
    this.activations = createActivations(net);
    this.deltas = createActivations(net);
    this.bits = new Int8Array(nUsers);
    this.r = new Float64Array(link.s.rows);
    this.y = new Float64Array(nUsers);

    // Measured, not computed from R and A: the network is told nothing about the link.
    const power = new Float64Array(nUsers);
    for (let n = 0; n < SCALING_SAMPLES; n++) {
      this.drawSample();
      for (let k = 0; k < nUsers; k++) power[k] += this.y[k] ** 2 / SCALING_SAMPLES;
    }
    for (let k = 0; k < nUsers; k++) inputScale[k] = 1 / Math.sqrt(power[k]);
  }

  /** Draws fresh bits and noise, at a random Eb/N0 of the training range, into bits and y. */
  private drawSample(): void {
    const { link, rng, bits, r, y } = this;
    const [low, high] = this.config.ebN0DbRange;
    const db = low + rng.uniform() * (high - low);
    drawBits(rng, bits);
    receive(link.s, link.amplitudes, bits, sigmaFromEbN0Db(db, link.amplitudes[0]), rng, r);
    matchedFilterBank(link.s, r, y);
  }

  get done(): boolean {
    return this.step >= this.config.steps;
  }

  /** One Adam step on a fresh batch. Returns the mean cross-entropy, in nats per bit. */
  trainStep(): number {
    const { bits, y, activations, gradient } = this;
    const { net, inputScale } = this.model;
    const { batchSize, learningRate, steps } = this.config;
    gradient.fill(0);
    let loss = 0;
    for (let n = 0; n < batchSize; n++) {
      this.drawSample();
      for (let k = 0; k < y.length; k++) activations[0][k] = y[k] * inputScale[k];
      const logits = forward(net, activations);
      for (let k = 0; k < bits.length; k++) loss += crossEntropy(logits[k], bits[k], log);
      backward(net, activations, bits, 1 / batchSize, gradient, this.deltas);
    }
    // The learning rate falls linearly to 1/50 of its initial value.
    const progress = this.step / steps;
    this.adam.step(net.params, gradient, learningRate * (1 - 0.98 * progress));
    this.step++;
    return loss / (batchSize * bits.length);
  }
}

/** Decides b_k = +1 when the network gives it a probability of at least one half. */
export function neuralDetector(model: NeuralModel): Detector {
  const activations = createActivations(model.net);
  return (y, decisions) => {
    for (let k = 0; k < y.length; k++) activations[0][k] = y[k] * model.inputScale[k];
    const logits = forward(model.net, activations);
    for (let k = 0; k < y.length; k++) decisions[k] = logits[k] >= 0 ? 1 : -1;
  };
}
