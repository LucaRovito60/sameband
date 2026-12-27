import type { Samples } from '../core/gps/acquisition';

/** How the numbers of a recording are stored: I and Q one after the other. */
export type SampleFormat = 'i1' | 'i8' | 'u8' | 'i16' | 'f32';

/** Bytes of one complex sample. */
export const BYTES_PER_SAMPLE: Record<SampleFormat, number> = {
  i1: 0.25,
  i8: 2,
  u8: 2,
  i16: 4,
  f32: 8,
};

/** Reads the samples and removes their mean, which is the receiver's own offset. */
export function decode(data: ArrayBuffer, format: SampleFormat, sampleRateHz: number): Samples {
  const count = Math.floor(data.byteLength / BYTES_PER_SAMPLE[format]);
  const re = new Float32Array(count);
  const im = new Float32Array(count);
  if (format === 'i1') {
    const bytes = new Uint8Array(data);
    for (let i = 0; i < count; i++) {
      const pair = bytes[i >> 2] >> (6 - 2 * (i & 3));
      re[i] = pair & 2 ? 1 : -1;
      im[i] = pair & 1 ? 1 : -1;
    }
    return { re, im, sampleRateHz };
  }
  const view = new DataView(data);
  const read = {
    i8: (i: number) => view.getInt8(i),
    u8: (i: number) => view.getUint8(i) - 127.5,
    i16: (i: number) => view.getInt16(2 * i, true),
    f32: (i: number) => view.getFloat32(4 * i, true),
  }[format];
  let meanRe = 0;
  let meanIm = 0;
  for (let i = 0; i < count; i++) {
    re[i] = read(2 * i);
    im[i] = read(2 * i + 1);
    meanRe += re[i];
    meanIm += im[i];
  }
  // Divided once, at the end: the mean of equal numbers is then that number.
  meanRe /= count;
  meanIm /= count;
  for (let i = 0; i < count; i++) {
    re[i] -= meanRe;
    im[i] -= meanIm;
  }
  return { re, im, sampleRateHz };
}

/** The recordings that come with the page; see public/gps/SOURCES.md. */
export const RECORDINGS = {
  patch: { file: 'patch-33ms.i8', format: 'i8', sampleRateHz: 4e6 },
  dish: { file: 'dish-100ms.i8', format: 'i8', sampleRateHz: 2e6 },
  dishLong: { file: 'dish-3s.i1', format: 'i1', sampleRateHz: 2e6 },
} as const;

/** Fetches a file of public/gps, with an error that says what to do. */
export async function download(file: string): Promise<Response> {
  const response = await fetch(`./gps/${file}`).catch(() => null);
  if (!response?.ok) {
    throw new Error('The recording did not download. Check the connection and try again.');
  }
  return response;
}

export async function fetchRecording(name: keyof typeof RECORDINGS): Promise<Samples> {
  const { file, format, sampleRateHz } = RECORDINGS[name];
  return decode(await (await download(file)).arrayBuffer(), format, sampleRateHz);
}
