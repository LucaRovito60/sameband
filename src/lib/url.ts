import { baseState, sceneFromUrl, type Scene } from '../scenes/scenes';
import { cleanMessage, DEFAULT_MESSAGE, MAX_LOUDNESS_DB } from './message';
import { decodeState, encodeState, type LabState } from './state';

/** `#scene=near-far&ebn0=9` or `#lab&codes=gold`: a place, plus what differs from its setup. */
export function toHash(scene: Scene | null, state?: LabState): string {
  const changes = state ? encodeState(state, baseState(scene)).toString() : '';
  return `#${scene ? `scene=${scene.id}` : 'lab'}${changes && `&${changes}`}`;
}

export function fromHash(hash: string): { scene: Scene | null; state: LabState } {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const scene = sceneFromUrl(params);
  return { scene, state: decodeState(params, baseState(scene)) };
}

/** The opening page: a message and how loud the other radios are. */
export interface HomeState {
  message: string;
  loudnessDb: number;
}

export const DEFAULT_HOME: HomeState = { message: DEFAULT_MESSAGE, loudnessDb: MAX_LOUDNESS_DB };

export function homeToHash({ message, loudnessDb }: HomeState): string {
  const params = new URLSearchParams();
  if (loudnessDb !== DEFAULT_HOME.loudnessDb) params.set('loud', String(loudnessDb));
  if (message !== DEFAULT_HOME.message) params.set('msg', message);
  const changes = params.toString();
  return `#home${changes && `&${changes}`}`;
}

/** `#gps` opens the receiver for real recordings, `#gps=loudest` one of its scenes; else null. */
export function gpsFromHash(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('gps');
}

/** Puts the scene in use in the address, so that reloading or going back returns to it. */
export function rememberGps(scene: string, detail = ''): void {
  history.replaceState(null, '', `#gps=${scene}${detail}`);
}

/** The opening page a hash points to, or null if it points to a scene or to the lab. */
export function homeFromHash(hash: string): HomeState | null {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  if (params.has('scene') || params.has('lab') || params.has('check') || params.has('gps'))
    return null;
  const loud = Number(params.get('loud') || NaN);
  return {
    message: cleanMessage(params.get('msg') ?? '') || DEFAULT_HOME.message,
    loudnessDb: Number.isFinite(loud)
      ? Math.min(MAX_LOUDNESS_DB, Math.max(0, Math.round(loud)))
      : DEFAULT_HOME.loudnessDb,
  };
}
