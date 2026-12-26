import { GOLD_LENGTH } from '../core/codes';
import { MAX_USERS, type CodeFamily, type LinkConfig } from '../core/link';
import { NEAR_FAR } from './presets';

/** Everything the user can set. This, and only this, goes in the URL. */
export interface LabState extends LinkConfig {
  /** Eb/N0 of user 1 in dB. */
  ebN0Db: number;
}

export const DEFAULT_STATE: LabState = { ...NEAR_FAR, ebN0Db: 7 };

export const CODE_LENGTHS: Record<CodeFamily, readonly number[]> = {
  walsh: [8, 16, 32],
  gold: [GOLD_LENGTH],
  random: [7, 15, 31, 63],
};

export const EBN0_RANGE = { min: 0, max: 14, step: 0.5 };
export const AMPLITUDE_RANGE = { min: -10, max: 30, step: 1 };
export const JAMMER_RANGE = { min: -10, max: 20, step: 1 };
export const MAX_SEED = 999_999;

const snap = (x: number, { min, max, step }: typeof EBN0_RANGE) =>
  Math.min(max, Math.max(min, Math.round(x / step) * step));

/** Returns the closest valid state: whatever the controls or a hand-edited link ask for, the lab can run it. */
export function normalizeState(state: LabState): LabState {
  const amplitudesDb = state.amplitudesDb
    .slice(0, MAX_USERS)
    .map((a, k) => (k === 0 ? 0 : snap(a, AMPLITUDE_RANGE)));
  if (amplitudesDb.length === 0) amplitudesDb.push(0);
  const lengths = CODE_LENGTHS[state.family].filter(
    (n) => state.family !== 'walsh' || n >= amplitudesDb.length,
  );
  const nChips = lengths.reduce((best, n) =>
    Math.abs(n - state.nChips) < Math.abs(best - state.nChips) ? n : best,
  );
  const extras: Partial<LabState> = {};
  if (state.delayChips !== undefined) {
    extras.delayChips = snap(state.delayChips, { min: 0, max: nChips - 1, step: 1 });
  }
  if (state.jammerDb !== undefined) {
    extras.jammerDb = snap(state.jammerDb, JAMMER_RANGE);
    extras.jammerFrequency = snap(state.jammerFrequency ?? 0, {
      min: 0,
      max: Math.floor(nChips / 2),
      step: 1,
    });
  }
  return {
    ...extras,
    family: state.family,
    nChips,
    amplitudesDb,
    seed: Math.min(MAX_SEED, Math.max(0, Math.round(state.seed))),
    ebN0Db: snap(state.ebN0Db, EBN0_RANGE),
  };
}

/** Only the scenes that have a jammer or a delay in their setup read and write these. */
const EXTRAS = [
  ['late', 'delayChips'],
  ['jam', 'jammerDb'],
  ['jamf', 'jammerFrequency'],
] as const;

/** Writes only what differs from `base`, so that links stay short. */
export function encodeState(state: LabState, base: LabState = DEFAULT_STATE): URLSearchParams {
  const params = new URLSearchParams();
  if (state.family !== base.family) params.set('codes', state.family);
  if (state.nChips !== base.nChips) params.set('n', String(state.nChips));
  const powers = state.amplitudesDb.join('_');
  if (powers !== base.amplitudesDb.join('_')) params.set('db', powers);
  if (state.ebN0Db !== base.ebN0Db) params.set('ebn0', String(state.ebN0Db));
  if (state.seed !== base.seed) params.set('seed', String(state.seed));
  for (const [key, field] of EXTRAS) {
    if (base[field] !== undefined && state[field] !== base[field]) {
      params.set(key, String(state[field]));
    }
  }
  return params;
}

export function decodeState(params: URLSearchParams, base: LabState = DEFAULT_STATE): LabState {
  const number = (key: string, fallback: number) => {
    const text = params.get(key);
    const value = text === null || text === '' ? NaN : Number(text);
    return Number.isFinite(value) ? value : fallback;
  };
  const family = params.get('codes');
  const powers = params.get('db')?.split('_').map(Number);
  const extras: Partial<LabState> = {};
  for (const [key, field] of EXTRAS) {
    const fallback = base[field];
    if (fallback !== undefined) extras[field] = number(key, fallback);
  }
  return normalizeState({
    ...extras,
    family:
      family !== null && Object.hasOwn(CODE_LENGTHS, family) ? (family as CodeFamily) : base.family,
    nChips: number('n', base.nChips),
    amplitudesDb: powers?.every(Number.isFinite) ? powers : base.amplitudesDb,
    seed: number('seed', base.seed),
    ebN0Db: number('ebn0', base.ebN0Db),
  });
}
