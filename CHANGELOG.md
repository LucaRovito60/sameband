# Changelog

## Unreleased

- New look: one dark band on every page, edged with a spreading code, three clear sections, and an opening page with the signal at full width.
- BER checker: flat Rayleigh fading for BPSK, QPSK and 16-QAM, with a correction for bits that fail together.
- BER checker: bits needed for a chosen precision, and a commented Python program for the chosen scenario.
- BER checker: the offset from theory is drawn on a ruler.
- BER checker: natural binary mapping is among the known causes, with a correction for errors that come in pairs.
- BER checker: tested on counts from two libraries written by others, CommPy and komm.

## 0.2.0

- BER checker: paste Eb/N0, errors and bits from your own simulation (BPSK, QPSK, 16-QAM, or synchronous CDMA with your codes) and get a statistical verdict, the offset in dB and the known mistakes compatible with the counts. Links, CSV and JSON.
- Opening page: a message sent by the weak user, read by a simple and by a multiuser receiver. Text and loudness can be changed and shared as a link.
- On phones, the error rates also appear next to the controls.

## 0.1.0

First release.

- Eight guided scenes and a free lab with up to 16 users, Walsh, Gold and random codes.
- Matched filter, decorrelator, MMSE, successive interference cancellation, optimal (joint maximum likelihood) detector, and a neural network trained in the page.
- Processing gain against a narrowband jammer, and codes that lose orthogonality when users are out of step.
- Bit error rates simulated in a Web Worker, with 95% intervals and closed-form curves on the same axes.
- Any setup can be shared as a link.
- Python reference, golden files and theory notes.
