import { Acquisition, type Samples } from '../core/gps/acquisition';
import { addNoise, matches } from '../core/gps/bury';
import { caCode, unusedCodes } from '../core/gps/cacode';
import { cancelSatellite } from '../core/gps/cancel';
import { follow } from '../core/gps/message';
import { refine } from '../core/gps/tracking';
import type { CodeName, FromGps, GpsRequest, Growth, ToGps } from './gps';

let samples: Samples | null = null;
let acquisition: Acquisition | null = null;
const unused = unusedCodes();
const chips = (name: CodeName) =>
  typeof name === 'number' ? caCode(name) : unused[Number(name.slice(1))];

/** Keeps the highest value of every column: a peak one sample wide must not get lost. */
function squeeze(sum: Float64Array, row: number, columns: number, into: Float32Array) {
  for (let i = 0; i < sum.length; i++) {
    const at = row * columns + Math.floor((i * columns) / sum.length);
    if (sum[i] > into[at]) into[at] = sum[i];
  }
}

function growth(search: Acquisition, code: Int8Array, columns: number): Growth {
  const rows = search.dopplers.length;
  const frames: Float32Array[] = [];
  search.dopplers.forEach((dopplerHz, row) => {
    search.growth(code, dopplerHz).forEach((sum, p) => {
      frames[p] ??= new Float32Array(rows * columns);
      squeeze(sum, row, columns, frames[p]);
    });
  });
  return { rows, columns, frames };
}

function run(request: GpsRequest): unknown {
  if (request.type === 'load') {
    samples = request.samples;
    acquisition = new Acquisition(samples, request.options);
    return null;
  }
  if (!samples || !acquisition) throw new Error('No recording is loaded');
  if (request.type === 'bury') {
    const { columns, dopplerHz } = request;
    const noisy = addNoise(samples, request.noiseDb, request.seed);
    return matches(noisy, request.codes.map(chips), dopplerHz).map((code) =>
      code.map(({ heights, ...rest }) => {
        const into = new Float32Array(columns);
        squeeze(heights, 0, columns, into);
        return { ...rest, heights: into };
      }),
    );
  }
  const code = chips(request.code);
  switch (request.type) {
    case 'search': {
      const { columns } = request;
      if (!columns) return { peak: acquisition.search(code) };
      const heights = new Float32Array(acquisition.dopplers.length * columns);
      const peak = acquisition.search(code, (sum, row) => squeeze(sum, row, columns, heights));
      return { peak, heights };
    }
    case 'growth':
      return growth(acquisition, code, request.columns);
    case 'refine':
      return refine(samples, code, request.peak, request.maxPeriods);
    case 'cancel':
      return cancelSatellite(samples, code, refine(samples, code, request.peak));
    case 'follow':
      return follow(samples, code, refine(samples, code, request.peak, 100));
  }
}

self.onmessage = ({ data }: MessageEvent<ToGps>) => {
  const reply: FromGps = { id: data.id };
  try {
    reply.answer = run(data);
  } catch (error) {
    reply.error = error instanceof Error ? error.message : String(error);
  }
  self.postMessage(reply);
};
