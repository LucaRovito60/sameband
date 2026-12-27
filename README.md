# SameBand

[![CI](https://github.com/LucaRovito60/sameband/actions/workflows/ci.yml/badge.svg)](https://github.com/LucaRovito60/sameband/actions/workflows/ci.yml)

**Dig a GPS satellite out of the noise, in your browser.** SameBand takes real radio recordings, finds the satellites in them, removes the loudest one to uncover those underneath, and catches the one that is wrong.

**[Look for satellites](https://lucarovito60.github.io/sameband/#gps)**, [open the lab](https://lucarovito60.github.io/sameband/#lab) or [check your own BER curve](https://lucarovito60.github.io/sameband/#check)

![One peak, satellite 6, towers over a real recording from a dish antenna. When it is removed and the heights are magnified 34 times, satellites 11, 14 and 19 stand out.](docs/satellites.gif)

This is a real recording, and every step runs in the page. Satellite 6 is far louder than the others. We know its code, so its signal can be measured, rebuilt and subtracted, and three more satellites clear the same bar.

## Six things to try on real GPS signals

1. **Find a satellite.** Slide its code along 10 thousandths of a second of radio and watch the peak grow. Then try [a wrong code](https://lucarovito60.github.io/sameband/#gps): same recording, same scale, nothing there.
2. **[Bury it, then dig it out again](https://lucarovito60.github.io/sameband/#gps=bury&noise=12&ms=1).** Add noise until the total power is up to 15 dB higher, and lose the satellite. Listen for more milliseconds and it comes back.
3. **[Remove the loudest one](https://lucarovito60.github.io/sameband/#gps=loudest)**: successive interference cancellation, the cure for the near-far problem, on a real signal.
4. **[Find the satellite that is wrong](https://lucarovito60.github.io/sameband/#gps=wrong-one).** Seven satellites disagree by 134 m. Leave the right one out and the other six agree to 0.7 m. It locates the antenna that made the recording, not you, and the page names only the area. Then the Doppler shifts check it a second way: all seven match their orbits within 0.6 Hz, once the radio's own 2,316 Hz error is taken away.
5. **[Ask a satellite what time it is](https://lucarovito60.github.io/sameband/#gps=clock)**, and see the bits that say so.
6. **Open your own recording** from any software radio. The file never leaves your device.

A satellite counts as found only if it beats, by 3 dB, the best of nine codes that no GPS satellite uses. A second receiver, written separately in Python, gives the same satellites, levels, residuals, Doppler shifts and time. [How it works, and what it leaves out](docs/THEORY.md#gps-on-real-recordings).

## The idea behind it

Several users transmit at the same moment on the same band. This is CDMA, and GPS works this way. The simple receiver breaks when one user is much stronger, and multiuser detection fixes it. The rest of SameBand shows how on simulated signals, and checks every curve that has a formula against that formula.

![A radio sends CAN YOU HEAR ME NOW? As the other radios grow to 100 times its power, a simple receiver gets 17 of 20 characters wrong, while a multiuser receiver still reads every one.](docs/message.gif)

Four radios, one band, one moment. Both receivers get the same signal and the same noise: only the second one uses what it knows about the other radios. Every character is simulated chip by chip.

## What you can do in the lab

- Type a message, make the other radios louder, and share the result as a link.
- Follow eight short scenes, from one user alone to a neural network against the optimal detector, a jammer and users out of step.
- Put up to 16 users on the same band and watch their chips add up.
- Make one user 20 dB stronger and see the weak one drown: the **near-far problem**.
- Train a small neural network in the page, in about ten seconds, and compare it with the classical detectors.
- Share any setup as a link. The same link gives the same numbers on every machine.

## Check your own BER curve

"My simulated BER does not match the theory" can be bad luck or a mistake. Paste Eb/N0, errors and bits, and the [checker](https://lucarovito60.github.io/sameband/#check) tells you:

- whether the counts are **compatible with the exact theory**, with at most 1% false alarms for the whole curve;
- **how many dB** the curve is off, with a 95% interval;
- **which known mistakes** would give the same counts: Eb/N0 used as Es/N0, a factor 2 in the noise variance, symbol errors reported as bit errors, natural binary mapping instead of Gray, no fading where there should be, spreading gain not accounted for.

No simulation yet? For the scenario you choose, the same page says how many bits each point needs for the precision you want, and writes a commented Python program that simulates it correctly. All the programs have been run, and their counts pass the checker.

It covers BPSK, QPSK and Gray 16-QAM, over AWGN or flat Rayleigh fading that is independent at every symbol, and synchronous CDMA over AWGN with your own codes and amplitudes. It sees counts, not code: it narrows the search, and it says so when several mistakes fit or none does. It was also tried on two libraries written by others, [CommPy and komm](docs/THEORY.md#the-ber-checker). Data stay in the browser. No block fading, channel coding or OFDM.

## The detectors

`y` is the output of the matched filters, `R` the correlations between codes, `A` the amplitudes, `σ²` the noise variance.

| Detector                             | How it decides                                     | What it costs                                                 |
| ------------------------------------ | -------------------------------------------------- | ------------------------------------------------------------- |
| Matched filter                       | sign of `y`                                        | Ignores the other users, so strong ones drown weak ones       |
| Decorrelator                         | sign of `R⁻¹ y`                                    | Removes all interference, amplifies the noise                 |
| MMSE                                 | sign of `(R + σ² A⁻²)⁻¹ y`                         | Needs amplitudes and noise level                              |
| Successive interference cancellation | strongest user first, subtract, repeat             | Works when powers differ, loses its advantage when they don't |
| Optimal (joint maximum likelihood)   | tries all `2^K` combinations of bits               | Exponential in the number of users: limited to 10 here        |
| Neural network                       | two hidden layers of 32, trained on simulated bits | Valid only for the codes and powers it was trained on         |

The neural network is here to be compared, not to win. In the near-far scene it comes close to the optimal detector, and it can't be expected to beat it.

## Verified against theory

![As users 2, 3 and 4 grow up to 20 dB stronger, the matched filter goes from misreading 1 bit in 98 of user 1 to 1 in 3.5, while the decorrelator stays at 1 in 610 and successive interference cancellation reaches 1 in 1,300.](docs/near-far.gif)

The near-far scenario: 4 users, random codes of length 15, amplitudes 1, 2, 4 and 10, Eb/N0 = 7 dB for the weakest user. Its bit error rate, from the Python reference:

| Detector                             | BER    | Source                     |
| ------------------------------------ | ------ | -------------------------- |
| Alone on the channel                 | 7.7e-4 | closed form                |
| Matched filter                       | 2.9e-1 | closed form                |
| Decorrelator                         | 1.7e-3 | closed form                |
| MMSE                                 | 1.7e-3 | closed form                |
| Successive interference cancellation | 7.6e-4 | simulation, 1,000,000 bits |
| Optimal (joint maximum likelihood)   | 7.6e-4 | simulation, 1,000,000 bits |

How the numbers are checked:

- **Two implementations.** The Python reference and the TypeScript core are written separately. Tests compare them through stored values, to a relative error of 1e-9 where there is no randomness.
- **Simulation against formulas.** For the linear detectors, the closed form must fall inside the 99.99% confidence interval of the simulation.
- **Error bars on screen.** Every simulated point shows its 95% interval. Points with too few errors are drawn as upper limits.

The theory is in [docs/THEORY.md](docs/THEORY.md) and the sources, with what was checked of each, in [docs/REFERENCES.md](docs/REFERENCES.md).

## Assumptions

For the simulated part: synchronous users (except in the last scene, where delays are whole chips), BPSK, additive white Gaussian noise, and a receiver that knows codes, amplitudes and noise level exactly. Real systems have delays, fading and estimation errors, and the results change there.

## Run it

Node 22 or later:

```
npm ci
npm run dev
npm test
```

The Python reference needs NumPy:

```
python3 -m venv .venv
.venv/bin/pip install -r reference/requirements.txt
npm run reference
npm run golden
```

`reference` runs its self-check and `golden` rewrites the values used by the tests.

## How it is built

Vite, Svelte and TypeScript. The signal processing and the neural network in `src/core/` are written by hand with no dependencies. Simulation and training run in Web Workers. There is no server and no tracking.

## How it was made

Built with Claude, an AI assistant, which wrote nearly all of the code, the tests and the text, the Python reference included. Luca Rovito chose what to build, what to check and what to publish. Both implementations come from the same assistant, so their agreement catches slips, not a misunderstanding they share: the formulas and the real recordings are the stronger check.

## Related work

- [Pseudorange](https://github.com/BeastBoyyy/pseudorange): a GPS receiver in Rust and WebAssembly that computes position, velocity and time in the browser, also on the recording by Daniel Estévez used here. If you want a receiver, look there. SameBand is about seeing why it works.
- [DSP Explorables](https://dsp.gundy.dev/communications/finding-signals/): interactive pages on signal processing, including spread spectrum with simulated Gold codes.
- [PySDR](https://pysdr.org/content/detection): a free textbook on software radio with Python.

## License

The code is under the [MIT License](LICENSE). The recordings in `public/gps/` come from others: Daniel Estévez (CC BY 4.0) and David Ohm (MIT). Details and changes in [public/gps/SOURCES.md](public/gps/SOURCES.md).
