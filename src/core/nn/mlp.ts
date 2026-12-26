import { exp } from '../elementary';
import type { Rng } from '../rng';

/**
 * Multilayer perceptron: tanh hidden layers and one logit per output. All the
 * weights live in a single vector, layer after layer; in each layer the row of
 * neuron i is its incoming weights followed by its bias.
 */
export interface Mlp {
  /** Neurons per layer, input first. */
  sizes: number[];
  params: Float64Array;
}

export function tanh(x: number): number {
  if (x > 20) return 1;
  if (x < -20) return -1;
  const e = exp(-2 * x);
  return (1 - e) / (1 + e);
}

export function sigmoid(x: number): number {
  return x >= 0 ? 1 / (1 + exp(-x)) : 1 - 1 / (1 + exp(x));
}

export function countParams(sizes: readonly number[]): number {
  let count = 0;
  for (let l = 1; l < sizes.length; l++) count += sizes[l] * (sizes[l - 1] + 1);
  return count;
}

/** Glorot initialisation: weight variance 2 / (inputs + outputs), biases at zero. */
export function createMlp(sizes: number[], rng: Rng): Mlp {
  const params = new Float64Array(countParams(sizes));
  let p = 0;
  for (let l = 1; l < sizes.length; l++) {
    const std = Math.sqrt(2 / (sizes[l - 1] + sizes[l]));
    for (let i = 0; i < sizes[l]; i++) {
      for (let j = 0; j < sizes[l - 1]; j++) params[p++] = std * rng.gaussian();
      p++; // bias
    }
  }
  return { sizes, params };
}

/** Activations of every layer; reused between samples to avoid allocations. */
export type Activations = Float64Array[];

export const createActivations = (net: Mlp): Activations =>
  net.sizes.map((size) => new Float64Array(size));

/** Forward pass. The input must already be in activations[0]; returns the logits. */
export function forward(net: Mlp, activations: Activations): Float64Array {
  const { sizes, params } = net;
  const last = sizes.length - 1;
  let p = 0;
  for (let l = 1; l <= last; l++) {
    const input = activations[l - 1];
    const output = activations[l];
    for (let i = 0; i < output.length; i++) {
      let sum = 0;
      for (let j = 0; j < input.length; j++) sum += params[p++] * input[j];
      sum += params[p++];
      output[i] = l === last ? sum : tanh(sum);
    }
  }
  return activations[last];
}

/** Binary cross-entropy of a logit, target 1 for bit +1:  log(1 + e^(-b x)). */
export function crossEntropy(logit: number, bit: number, log: (x: number) => number): number {
  const margin = bit * logit;
  return margin > 0 ? log(1 + exp(-margin)) : -margin + log(1 + exp(margin));
}

/**
 * Backward pass for the sample last seen by `forward`. Adds to `gradient` the
 * derivatives of the mean cross-entropy over the outputs, times `weight`.
 * `deltas` is scratch space with the same shape as the activations.
 */
export function backward(
  net: Mlp,
  activations: Activations,
  bits: ArrayLike<number>,
  weight: number,
  gradient: Float64Array,
  deltas: Activations,
): void {
  const { sizes, params } = net;
  const last = sizes.length - 1;
  // d/dx log(1 + e^(-b x)) = sigmoid(x) - (b + 1) / 2
  for (let i = 0; i < sizes[last]; i++) {
    deltas[last][i] = ((sigmoid(activations[last][i]) - (bits[i] + 1) / 2) * weight) / sizes[last];
  }
  let start = params.length;
  for (let l = last; l >= 1; l--) {
    const nIn = sizes[l - 1];
    const input = activations[l - 1];
    const below = deltas[l - 1];
    start -= sizes[l] * (nIn + 1);
    below.fill(0);
    let p = start;
    for (let i = 0; i < sizes[l]; i++) {
      const delta = deltas[l][i];
      for (let j = 0; j < nIn; j++, p++) {
        below[j] += delta * params[p];
        gradient[p] += delta * input[j];
      }
      gradient[p++] += delta;
    }
    // Through the tanh of the layer below; the input layer has none.
    if (l > 1) for (let j = 0; j < nIn; j++) below[j] *= 1 - input[j] * input[j];
  }
}
