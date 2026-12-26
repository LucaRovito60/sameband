import { baseState, sceneFromUrl, type Scene } from '../scenes/scenes';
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
