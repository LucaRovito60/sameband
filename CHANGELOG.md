# Changelog

## 0.5.0

- New look for the whole site: the colours of a navigation chart, with magenta kept for the signal we follow, and the B612 typeface, drawn for cockpit displays.
- Real GPS: an index of the six parts at the side; noise is drawn grey and only the satellites found are coloured.
- Real GPS: a second check of the position from the Doppler shifts. The seven satellites match their orbits within 0.6 Hz once the radio's own tuning error is removed.
- Opening page: the real recording first, then the four radios, then the rest of the site as a list.
- Real GPS: a receiver in the page, on two real recordings. Find a satellite in 10 ms of noise, compare a wrong code at the same scale, search all 32 codes.
- Bury a satellite under added noise, then recover it by listening for longer.
- Remove the loudest satellite from a dish recording and see three more appear.
- Find the satellite whose signal disagrees with the others, with their orbits and the Earth drawn to scale.
- Read the date and time that a satellite sends, bit by bit, with its parity checks.
- Open your own I/Q recording. It stays on your device.
- An independent GPS receiver in NumPy, and tests against it.
- The opening page starts with the real recording; links to source code, theory and references on every page.

## 0.3.0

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
