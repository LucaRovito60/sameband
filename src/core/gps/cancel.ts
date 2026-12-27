import { samplesPerPeriod, type Samples } from './acquisition';
import { CHIP_RATE_HZ, CODE_LENGTH, L1_HZ } from './cacode';
import { correlate, type Lock } from './tracking';

/**
 * Successive interference cancellation on a recording: rebuilds the signal of
 * one satellite and subtracts it. Amplitude and phase are estimated on every
 * code period, so data bits and slow drifts need no separate treatment.
 */
function cancel(x: Samples, code: Int8Array, lock: Lock): Samples {
  const n = samplesPerPeriod(x.sampleRateHz);
  const re = x.re.slice();
  const im = x.im.slice();
  const step = (CHIP_RATE_HZ * (1 + lock.dopplerHz / L1_HZ)) / x.sampleRateHz;
  const turn = (2 * Math.PI * lock.dopplerHz) / x.sampleRateHz;
  const start = Math.round(lock.startChips / step);
  // The stretch before the first whole period counts as one more, shorter, period.
  for (let first = start > 0 ? start - n : 0; first < re.length; first += n) {
    const from = Math.max(first, 0);
    const length = Math.min(first + n, re.length) - from;
    if (length <= 0) continue;
    const [sum] = correlate(x, code, lock, { first: from, length }, [0]);
    const ar = sum.re / length;
    const ai = sum.im / length;
    for (let i = from; i < from + length; i++) {
      const at = Math.floor(i * step - lock.startChips) % CODE_LENGTH;
      const chip = code[at < 0 ? at + CODE_LENGTH : at];
      const c = Math.cos(turn * i);
      const s = Math.sin(turn * i);
      re[i] -= chip * (ar * c - ai * s);
      im[i] -= chip * (ar * s + ai * c);
    }
  }
  return { re, im, sampleRateHz: x.sampleRateHz };
}

/**
 * A real receiver rounds the edges of the chips, so one sharp replica leaves
 * something behind. Two more, half a chip early and late, pick that up.
 */
export function cancelSatellite(x: Samples, code: Int8Array, lock: Lock): Samples {
  return [0, 0.5, -0.5, 0].reduce(
    (left, chips) => cancel(left, code, { ...lock, startChips: lock.startChips + chips }),
    x,
  );
}
