import { MediaQuery } from 'svelte/reactivity';

const dark = new MediaQuery('prefers-color-scheme: dark');

/** Reads CSS custom properties for canvas drawing; redraws follow the colour scheme. */
export function readColors<K extends string>(names: readonly K[]): Record<K, string> {
  void dark.current;
  const style = getComputedStyle(document.documentElement);
  return Object.fromEntries(
    names.map((name) => [name, style.getPropertyValue(name).trim()]),
  ) as Record<K, string>;
}
