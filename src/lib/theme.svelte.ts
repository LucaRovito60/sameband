import { MediaQuery } from 'svelte/reactivity';

const dark = new MediaQuery('prefers-color-scheme: dark');

/** Reads CSS custom properties where a canvas is; redraws follow the colour scheme. */
export function readColors<K extends string>(
  names: readonly K[],
  element: Element = document.documentElement,
): Record<K, string> {
  void dark.current;
  const style = getComputedStyle(element);
  return Object.fromEntries(
    names.map((name) => [name, style.getPropertyValue(name).trim()]),
  ) as Record<K, string>;
}
