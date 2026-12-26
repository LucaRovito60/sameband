# SameBand

**CDMA you can see.** An interactive lab that runs entirely in your browser: several users transmit at the same time on the same band, the simple receiver breaks, and multiuser detection fixes it. Every curve is checked against theory.

> Draft README. Demo link, GIF and badges are added at release (see the roadmap).

## What you can do

- Put up to 16 users on the same band and watch their chips add up.
- Make one user 20 dB stronger and see the weak one drown: the **near-far problem**.
- Switch detector and watch the bit error rate change: matched filter, decorrelator, MMSE, successive interference cancellation, the optimal detector, and a small neural network trained live in the page.
- Share any configuration as a link.

## Verified against theory

In the built-in near-far scenario (4 users, length-15 random codes, one user 20 dB above the weakest, Eb/N0 = 7 dB for the weak user), the weak user's bit error rate is:

| Detector                             | BER    |
| ------------------------------------ | ------ |
| Single-user bound                    | 7.7e-4 |
| Matched filter                       | 2.9e-1 |
| Decorrelator                         | 1.7e-3 |
| MMSE                                 | 1.7e-3 |
| Successive interference cancellation | 7.6e-4 |
| Optimal (maximum likelihood)         | 7.6e-4 |

These numbers come from the Python reference and are reproduced by the test suite:

```
python3 reference/mud_reference.py
```

Closed-form error probabilities are compared with Monte Carlo estimates inside confidence intervals. The Python reference and the TypeScript core are written independently and compared through golden files.

## Assumptions

Synchronous users, BPSK, additive white Gaussian noise, known codes and amplitudes at the receiver. Results change outside these assumptions, and the app says so where it matters.

## Stack

Vite, Svelte, TypeScript. No backend, no tracking, no dependencies in the signal-processing core. The neural network is written by hand.

## License

MIT
