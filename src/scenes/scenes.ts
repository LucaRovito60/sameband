import { NEAR_FAR } from '../lib/presets';
import { DEFAULT_STATE, type LabState } from '../lib/state';
import type { SweepKind } from '../workers/sweep';

export type View =
  | 'signals'
  | 'spectrum'
  | 'constellations'
  | 'correlation'
  | 'errors'
  | 'network'
  | 'jammer'
  | 'delays';
export type Control = 'users' | 'ebN0' | 'codes' | 'power' | 'seed' | 'jammer' | 'delay';

/** A guided scene is data: a setup, the text beside it, and which parts of the lab it shows. */
export interface Scene {
  id: string;
  title: string;
  state: LabState;
  text: string[];
  /** One thing to do, whose outcome the scene has prepared. */
  task: string;
  controls: Control[];
  /** In reading order. */
  views: View[];
  detectors: SweepKind[];
}

const nearFar: LabState = { ...NEAR_FAR, ebN0Db: 7 };

export const SCENES: readonly Scene[] = [
  {
    id: 'one-user',
    title: 'One user, alone',
    state: { family: 'random', nChips: 15, amplitudesDb: [0], seed: 2124, ebN0Db: 5 },
    text: [
      'A radio sends bits, each one +1 or −1. Here a bit is not one long pulse but a quick pattern of 15 short ones, called chips. The pattern is the user’s code. To send −1, the whole pattern is flipped.',
      'Shorter pulses need more band: the same energy is spread over a band about 15 times wider. The receiver knows the code, so it can compare what it hears with the pattern, add up all 15 chips, and get the bit back. A receiver that does just this is called a matched filter.',
    ],
    task: 'Lower Eb/N0, the energy of a bit compared with the noise. The errors in the table go up.',
    controls: ['ebN0'],
    views: ['signals', 'spectrum', 'errors'],
    detectors: ['mf'],
  },
  {
    id: 'orthogonal',
    title: 'Two users, same band, same time',
    state: { family: 'walsh', nChips: 8, amplitudesDb: [0, 0], seed: 1, ebN0Db: 7 },
    text: [
      'Now two users transmit together. Their chips add up in the air, and the antenna gets only the sum.',
      'The two codes are orthogonal: multiply them chip by chip, add up the results, and you get exactly zero. Comparing the sum with user 1’s code therefore cancels user 2, and user 1 is read as well as if it were alone. The few errors left come from the noise.',
    ],
    task: 'Make user 2 a thousand times stronger: +30 dB. The error rate of user 1 stays where it is.',
    controls: ['power', 'ebN0'],
    views: ['signals', 'constellations', 'correlation', 'errors'],
    detectors: ['mf'],
  },
  {
    id: 'interference',
    title: 'Codes that overlap',
    state: { family: 'random', nChips: 7, amplitudesDb: [0, 0], seed: 2, ebN0Db: 7 },
    text: [
      'Orthogonal codes are few, no more than the chips in a bit, and they work only while all users are perfectly in step. So systems also use codes that overlap a little. These two have a correlation of 0.43 instead of 0.',
      'Now 43% of user 2’s signal leaks into the output for user 1. Look at the dots: each group splits in two, depending on the bit user 2 sent, and one half moves towards the wrong side. User 1 is misread over 20 times more often than alone.',
    ],
    task: 'Raise user 2 to +6 dB, twice the amplitude. The inner groups reach the line, and errors climb to 16%.',
    controls: ['power', 'ebN0'],
    views: ['constellations', 'correlation', 'errors', 'signals'],
    detectors: ['mf'],
  },
  {
    id: 'near-far',
    title: 'The near-far problem',
    state: nearFar,
    text: [
      'User 1 is far from the antenna. The other three are closer and arrive stronger, user 4 by 20 dB: a hundred times the power. Each code overlaps user 1’s only in part, but a part of something strong is a lot. Together the leaks can reach twice the signal of user 1.',
      'The matched filter compares with one code and ignores the other users. It gets user 1 wrong almost once in three bits.',
    ],
    task: 'Raise Eb/N0 all the way, which means less noise. The error rate stays above 25%: noise is not the problem here.',
    controls: ['ebN0', 'power'],
    views: ['errors', 'constellations', 'signals', 'correlation'],
    detectors: ['mf'],
  },
  {
    id: 'multiuser',
    title: 'Use what you know about the others',
    state: nearFar,
    text: [
      'The receiver knows every code, so interference is not random noise: it has a structure, and it can be removed. The decorrelator removes all of it, at the price of a little more noise. MMSE looks for the best balance between the two.',
      'Successive interference cancellation (SIC) reads the strongest user first, subtracts it from the signal, and moves on to the next. When it gets to user 1, almost nothing is left in the way: same signal, same noise, and errors fall from 29% to less than 0.1%.',
    ],
    task: 'Press “Set equal power”. SIC has no strong user to start from, reads user 1 with all the interference still there, and does no better than the matched filter.',
    controls: ['power', 'ebN0'],
    views: ['errors', 'constellations'],
    detectors: ['mf', 'decorrelator', 'mmse', 'sic'],
  },
  {
    id: 'neural',
    title: 'A network against the optimum',
    state: nearFar,
    text: [
      'The optimal detector tries every combination of bits and keeps the one that best explains the signal. With 4 users that is 16 tries per bit, with 20 users over a million.',
      'A small neural network can learn the decision from examples instead. Train it and watch its stars drop in the chart, past the linear detectors and down to the optimum. It stops there: no detector does better.',
    ],
    task: 'Once it is trained, change the power of any user. The other detectors recompute a formula, while the network has to start again.',
    controls: ['power', 'ebN0'],
    views: ['network', 'errors'],
    detectors: ['mf', 'mmse', 'ml', 'nn'],
  },
  {
    id: 'jammer',
    title: 'A jammer on the band',
    state: {
      family: 'random',
      nChips: 63,
      amplitudesDb: [0],
      seed: 1,
      ebN0Db: 7,
      jammerDb: 10,
      jammerFrequency: 11,
    },
    text: [
      'Why spread a signal at all? Here user 1 is alone, but someone transmits a pure tone in the middle of the band, with ten times its power. Without spreading, a tone like this on the carrier leaves user 1 close to a coin flip: 43% of the bits are wrong.',
      'The receiver multiplies what it hears by the code. That gathers user 1 back into a narrow peak and, in the same move, scatters the jammer over the whole band. With 63 chips the balance shifts by about 63 times, 18 dB, and the errors drop to under 2%.',
    ],
    task: 'Move the jammer across the band. The gain changes, because this code does not fill every frequency equally: 18 dB is the average.',
    controls: ['jammer', 'ebN0'],
    views: ['jammer', 'errors'],
    detectors: ['mf'],
  },
  {
    id: 'delays',
    title: 'Out of step',
    state: {
      family: 'walsh',
      nChips: 32,
      amplitudesDb: [0, 0],
      seed: 1,
      ebN0Db: 7,
      delayChips: 0,
    },
    text: [
      'Orthogonal codes looked perfect in scene 2, but there every user was exactly in step. Real transmitters sit at different distances, and their bits arrive at different times.',
      'Delay user 2 by one chip and these two Walsh codes become the same pattern: all of user 2 lands on user 1, and errors go from 1 in 1,300 to almost 1 in 4. Two chips late, they are orthogonal again.',
    ],
    task: 'Set the delay to 1, then switch to Gold codes. They are never perfect, but no pair of them, at any delay, leaks more than 55%.',
    controls: ['delay', 'codes', 'power', 'ebN0'],
    views: ['delays', 'errors'],
    detectors: ['mf', 'decorrelator'],
  },
];

/** The place a URL points to: a scene, or the free lab. */
export function sceneFromUrl(params: URLSearchParams): Scene | null {
  if (params.has('lab')) return null;
  return SCENES.find((s) => s.id === params.get('scene')) ?? SCENES[0];
}

export const baseState = (scene: Scene | null): LabState => scene?.state ?? DEFAULT_STATE;
