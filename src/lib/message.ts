import { drawBits, matchedFilterBank, receive } from '../core/channel';
import { applyLinear, linearDetectorMatrix } from '../core/detectors';
import { buildLink, STREAM } from '../core/link';
import { Rng } from '../core/rng';
import { sigmaFromEbN0Db } from '../core/theory';
import { NEAR_FAR } from './presets';

/** 64 characters, 6 bits each: whatever the errors, the result is always something to read. */
const ALPHABET = " ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789.,!?'-+*/=()%&@#$:;<>_~^|[]";
const BITS_PER_CHARACTER = 6;

export const MAX_CHARACTERS = 20;
export const DEFAULT_MESSAGE = 'CAN YOU HEAR ME NOW?';
export const MAX_LOUDNESS_DB = 20;
/** Enough for a user alone to be read without errors: 1 wrong bit in 260,000. */
export const MESSAGE_EBN0_DB = 10;

/** What can be sent of a text: upper case, without accents or unknown characters. */
export function cleanMessage(text: string): string {
  return [...text.normalize('NFD').toUpperCase()]
    .filter((c) => ALPHABET.includes(c))
    .slice(0, MAX_CHARACTERS)
    .join('');
}

const bitsOf = (text: string): (-1 | 1)[] =>
  [...text].flatMap((c) =>
    Array.from({ length: BITS_PER_CHARACTER }, (_, i) => ((ALPHABET.indexOf(c) >> i) & 1 ? 1 : -1)),
  );

function textOf(soft: readonly number[]): string {
  let text = '';
  for (let at = 0; at < soft.length; at += BITS_PER_CHARACTER) {
    let index = 0;
    for (let i = 0; i < BITS_PER_CHARACTER; i++) if (soft[at + i] >= 0) index |= 1 << i;
    text += ALPHABET[index];
  }
  return text;
}

/** The near-far users, with the loudest one at the given level and the others in proportion. */
export function crowd(loudnessDb: number) {
  const top = NEAR_FAR.amplitudesDb[NEAR_FAR.amplitudesDb.length - 1];
  return buildLink({
    ...NEAR_FAR,
    amplitudesDb: NEAR_FAR.amplitudesDb.map((db) => (db * loudnessDb) / top),
  });
}

/**
 * Sends a text as the bits of user 1, chip by chip, together with random bits
 * of the other users. Noise and other bits stay the same at every loudness.
 */
export function transmit(message: string, loudnessDb: number) {
  const link = crowd(loudnessDb);
  const { s, r, amplitudes } = link;
  const sigma = sigmaFromEbN0Db(MESSAGE_EBN0_DB);
  const decorrelator = linearDetectorMatrix('decorrelator', r, amplitudes, sigma);
  const rng = new Rng(NEAR_FAR.seed, STREAM.message);
  const bits = new Int8Array(amplitudes.length);
  const soft = new Float64Array(amplitudes.length);
  const simple: number[] = [];
  const multiuser: number[] = [];
  for (const bit of bitsOf(message)) {
    drawBits(rng, bits);
    bits[0] = bit;
    const y = matchedFilterBank(s, receive(s, amplitudes, bits, sigma, rng));
    simple.push(y[0]);
    multiuser.push(applyLinear(decorrelator, y, soft)[0]);
  }
  return { simple: textOf(simple), multiuser: textOf(multiuser) };
}
