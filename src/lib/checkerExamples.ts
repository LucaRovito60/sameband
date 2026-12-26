import type { Example } from './checker';

/** Counts produced by reference/link_simulator.py, with a mistake switched on where the name says so. */
export const EXAMPLES: Example[] = [
  {
    name: 'QPSK, 3 dB off',
    input: {
      kind: 'qpsk',
      data: '0 3272 20000\n2 2086 20000\n4 1070 20000\n6 464 20000\n8 237 40000',
    },
  },
  {
    name: 'QPSK, correct',
    input: {
      kind: 'qpsk',
      data: '0 1619 20000\n2 731 20000\n4 273 20000\n6 235 100000\n8 88 400000',
    },
  },
  {
    name: '16-QAM, too many errors',
    input: {
      kind: 'qam16',
      data: '0 4780 10000\n2 3494 10000\n4 2225 10000\n6 1048 10000\n8 375 10000\n10 234 30000',
    },
  },
  {
    name: '16-QAM with fading, correct',
    input: {
      kind: 'qam16',
      channel: 'rayleigh',
      data: '0 7850 40000\n3 5564 40000\n6 3645 40000\n9 1960 40000\n12 1115 40000',
    },
  },
  {
    name: 'CDMA with MMSE, too good',
    input: {
      kind: 'cdma',
      data: '0 490 10000\n2 209 10000\n4 253 50000\n6 203 320000\n8 6 400000',
      codes:
        '1 -1 1 -1 1 -1 -1 1 -1 -1 1 1 1 -1 -1\n-1 1 1 1 -1 -1 1 1 -1 -1 -1 -1 -1 1 -1\n-1 -1 -1 1 -1 1 1 1 1 1 -1 1 1 1 -1\n1 1 -1 -1 -1 -1 1 -1 -1 1 -1 -1 -1 -1 1',
      layout: 'rows',
      amplitudes: '1 2 4 10',
      user: 1,
      detector: 'mmse',
    },
  },
];
