import { describe, expect, it } from 'vitest';
import { createDetector } from '../src/core/detectors';
import { log } from '../src/core/elementary';
import { buildLink } from '../src/core/link';
import { BerSimulation } from '../src/core/montecarlo';
import {
  backward,
  countParams,
  createActivations,
  createMlp,
  crossEntropy,
  forward,
  type Mlp,
} from '../src/core/nn/mlp';
import { neuralDetector, Trainer, TRAINING } from '../src/core/nn/trainer';
import { Rng } from '../src/core/rng';
import { wilsonInterval, Z_9999 } from '../src/core/stats';
import { sigmaFromEbN0Db } from '../src/core/theory';
import { NEAR_FAR } from '../src/lib/presets';
import { individuallyOptimalDetector } from './optimal';

describe('gradient', () => {
  it('matches central finite differences for every weight and bias', () => {
    const net = createMlp([3, 5, 4, 2], new Rng(1));
    expect(net.params.length).toBe(countParams([3, 5, 4, 2]));
    const input = [0.7, -1.3, 0.2];
    const bits = [1, -1];
    const loss = (n: Mlp) => {
      const activations = createActivations(n);
      activations[0].set(input);
      const logits = forward(n, activations);
      return (crossEntropy(logits[0], bits[0], log) + crossEntropy(logits[1], bits[1], log)) / 2;
    };
    const activations = createActivations(net);
    activations[0].set(input);
    forward(net, activations);
    const gradient = new Float64Array(net.params.length);
    backward(net, activations, bits, 1, gradient, createActivations(net));

    const h = 1e-5;
    const numeric = gradient.map((_, i) => {
      const shifted = (delta: number) => {
        const params = Float64Array.from(net.params);
        params[i] += delta;
        return loss({ ...net, params });
      };
      return (shifted(h) - shifted(-h)) / (2 * h);
    });
    const largest = Math.max(...numeric.map(Math.abs));
    expect(largest).toBeGreaterThan(0.01);
    gradient.forEach((g, i) => {
      const scale = Math.max(Math.abs(g), Math.abs(numeric[i]), 1e-4 * largest);
      expect(Math.abs(g - numeric[i]) / scale).toBeLessThan(1e-5);
    });
  });
});

it('training is reproducible', () => {
  const run = () => {
    const trainer = new Trainer(buildLink(NEAR_FAR), 3, { ...TRAINING, steps: 20 });
    while (!trainer.done) trainer.trainStep();
    return trainer.model.net.params;
  };
  expect(run()).toEqual(run());
});

describe('trained on the near-far case', () => {
  const link = buildLink(NEAR_FAR);
  const trainer = new Trainer(link, NEAR_FAR.seed);
  const losses: number[] = [];
  while (!trainer.done) losses.push(trainer.trainStep());
  const network = neuralDetector(trainer.model);

  it('the loss falls', () => {
    const mean = (values: number[]) => values.reduce((a, b) => a + b, 0) / values.length;
    expect(mean(losses.slice(-200))).toBeLessThan(0.1 * mean(losses.slice(0, 20)));
  });

  // The true floor for the error rate of one user is the individually optimal
  // detector; the jointly optimal one is checked too, as the lab shows that one.
  it.each([2, 5, 7])('at %d dB it lies between the optimum and the matched filter', (ebN0Db) => {
    const sigma = sigmaFromEbN0Db(ebN0Db);
    const { r, amplitudes } = link;
    const simulation = new BerSimulation(
      link,
      sigma,
      [
        network,
        createDetector('mf', r, amplitudes, sigma),
        createDetector('ml', r, amplitudes, sigma),
        individuallyOptimalDetector(r, amplitudes, sigma),
      ],
      { minErrors: Infinity, minBits: 0, maxBits: 200_000, watchedUser: 0 },
      new Rng(77, 9),
    );
    while (!simulation.done) simulation.runBlock();
    const [nn, mf, ml, floor] = simulation.tallies.map((t) =>
      wilsonInterval(t.errors[0], t.bits, Z_9999),
    );
    expect(nn.high).toBeGreaterThanOrEqual(ml.low);
    expect(nn.high).toBeGreaterThanOrEqual(floor.low);
    expect(nn.high).toBeLessThan(mf.low);
  });
});
