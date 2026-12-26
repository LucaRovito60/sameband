const SUPERSCRIPT = '⁰¹²³⁴⁵⁶⁷⁸⁹';

/** 0.29 -> "29.0%", 7.7e-4 -> "7.7×10⁻⁴". */
export function formatBer(p: number): string {
  if (p === 0) return '0';
  if (p >= 0.00995) return `${(100 * p).toFixed(1)}%`;
  if (p < 1e-99) return '<10⁻⁹⁹';
  const [mantissa, exponent] = p.toExponential(1).split('e');
  const digits = [...String(Math.abs(Number(exponent)))].map((d) => SUPERSCRIPT[Number(d)]);
  return `${mantissa}×10⁻${digits.join('')}`;
}

/** The same number for people: "1 bit in 1,300". */
export function formatOneIn(p: number): string {
  if (p < 1e-9) return 'practically never';
  const n = 1 / p;
  const rounded = n < 10 ? Math.round(n * 10) / 10 : Number(n.toPrecision(2));
  return `1 bit in ${rounded.toLocaleString('en-US')}`;
}

export function formatCount(n: number): string {
  return n.toLocaleString('en-US');
}

export const formatDb = (db: number): string =>
  `${db > 0 ? '+' : db < 0 ? '−' : ''}${Math.abs(db)} dB`;
