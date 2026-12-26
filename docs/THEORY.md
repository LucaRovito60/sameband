# Theory

The mathematics behind SameBand, in the notation of Verdú's _Multiuser Detection_ [1]. Numbers in brackets refer to [REFERENCES.md](REFERENCES.md).

## Model

`K` users transmit at the same time on the same band, one bit each per interval, with all bit intervals aligned.

| Symbol                | Meaning                                                      |
| --------------------- | ------------------------------------------------------------ |
| `N`                   | chips per bit (spreading factor)                             |
| `s_k`                 | code of user k: `N` chips of value `±1/√N`, so its norm is 1 |
| `S`                   | `N×K` matrix with the codes as columns                       |
| `A = diag(A_1 … A_K)` | received amplitudes                                          |
| `b`                   | bits, each `−1` or `+1` with equal probability               |
| `σ²`                  | noise variance per chip                                      |

The receiver gets

```
r = S A b + n
```

and compares it with every code (a bank of matched filters):

```
y = Sᵀ r = R A b + z,     R = Sᵀ S,     z ~ N(0, σ² R)
```

`y` is a sufficient statistic: no information about `b` is lost by keeping only `y`. `R` holds the correlations `ρ_jk` between codes, with ones on the diagonal. The noise `z` is correlated because the filters of different users look at the same chips. With orthogonal codes `R = I`, and each user is on its own.

For user k, `Eb = A_k²` and `N0 = 2σ²`, so `Eb/N0 = A_k² / (2σ²)`. In the app, Eb/N0 always refers to user 1, whose amplitude is 1.

**Example.** At Eb/N0 = 7 dB, `10^0.7 = 5.01`, so `σ = 1/√(2 · 5.01) = 0.316`.

## Detectors

| Detector               | Decision                                                           | Remarks                                                                                                  |
| ---------------------- | ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Matched filter         | `sgn(y)`                                                           | Treats the other users as noise.                                                                         |
| Decorrelator [2]       | `sgn(R⁻¹ y)`                                                       | `R⁻¹y = A b + R⁻¹z`: no interference, more noise. Needs no amplitudes. Needs linearly independent codes. |
| Linear MMSE [3]        | `sgn((R + σ²A⁻²)⁻¹ y)`                                             | Tends to the decorrelator as `σ → 0` and to the matched filter as `σ → ∞`.                               |
| SIC [4]                | strongest first: `b̂_k = sgn(y_k)`, then `y_j ← y_j − A_k b̂_k ρ_jk` | A wrong decision doubles the interference it was meant to remove.                                        |
| Optimal (joint ML) [5] | `argmax_b 2 bᵀA y − bᵀA R A b`                                     | Exhaustive search over `2^K` vectors; limited to `K ≤ 10` here.                                          |
| Neural network [6]     | sign of the logits of a small MLP fed with `y`                     | Trained in the page for one set of codes and powers.                                                     |

### What "optimal" means

Two different detectors deserve the name [1].

- The **jointly optimal** detector picks the most likely vector `b`. It minimises the probability of getting _any_ bit of the vector wrong. This is the one in the app.
- The **individually optimal** detector picks, for each user, the more likely bit after averaging over all the bits of the others. It minimises the error rate of _that user_.

They almost always agree, and their error rates merge as the noise decreases. At low Eb/N0 with heavily correlated codes there is a small gap: with 5 equal-power users, random codes of length 7 and Eb/N0 = 0 dB, a simulation gives 18.2% for the first and 17.5% for the second. So the strict lower limit for the curves of the app is the individually optimal detector. The tests compare the network with both.

## Error probability

`Q(x) = ½ erfc(x/√2)` is the Gaussian tail.

**User alone:** `P_k = Q(A_k/σ) = Q(√(2 Eb/N0))`.

**Any linear detector** `sgn(M y)`. With `m_k` the k-th row of `M`, the output for user k is `m_kᵀ R A b` plus Gaussian noise of variance `σ² m_kᵀ R m_k`. Averaging over the `2^(K−1)` equally likely bit patterns of the other users:

```
P_k = 2^−(K−1) · Σ_patterns Q( (m_kᵀ R A b)|_{b_k=+1} / (σ √(m_kᵀ R m_k)) )
```

`M = I` gives the matched filter, `M = R⁻¹` the decorrelator, and the MMSE matrix the MMSE detector. This is exact, not a Gaussian approximation of the interference.

**Decorrelator**, where the sum collapses:

```
P_k = Q( A_k / (σ √[R⁻¹]_kk) )
```

The other amplitudes do not appear: the decorrelator is near-far resistant. `[R⁻¹]_kk ≥ 1` is the factor by which it raises the noise power.

**SIC, joint ML, neural network:** no simple closed form. The app shows simulation only, and says so.

**Example: two users.** Let the correlation be `ρ` and both amplitudes 1. The matched filter output for user 1 is `1 ± ρ` plus noise, so `P_1 = ½ Q((1+ρ)/σ) + ½ Q((1−ρ)/σ)`. With `ρ = 3/7` and Eb/N0 = 7 dB this is 1.8%, against 0.077% for the user alone. The decorrelator has `[R⁻¹]_11 = 1/(1−ρ²) = 1.225`, a noise increase of 0.88 dB.

## Codes

- **Walsh–Hadamard**, `N` a power of two: orthogonal, `R = I`, as long as users are synchronous. The app gives out two codes last: all ones, which does not spread, and `+−+−…`, a square wave whose energy sits on a few lines.
- **Gold** [7], `N = 31`, from the preferred pair `x⁵+x²+1` and `x⁵+x⁴+x³+x²+1`: 33 codes whose periodic cross-correlations take only the values −9, −1 and 7 (before dividing by 31).
- **Random**: independent `±1` chips from a seeded generator.

## Jammer and processing gain

A narrowband jammer is a tone with one sample per chip, mean power `J` per chip and a phase `θ` that is uniform and new in every bit: `j_i = √(2J) cos(2π f i/N + θ)`, with `f` in cycles per bit.

Before despreading, a user of amplitude `A` has power `A²/N` per chip, so the jammer-to-signal ratio is `N J/A²`. The matched filter keeps `A` for the user and turns the jammer into `√(2J) |C(f)| cos θ'`, where

```
C(f) = Σ_i s_i e^(−j2π f i/N)
```

Its mean power is `J |C(f)|²`, and the ratio improves by

```
G(f) = N / |C(f)|²
```

By Parseval's theorem `|C(f)|²` averages to 1 over the `N` frequencies `0, 1, …, N−1`: averaged over the band, the jammer power left is `J`, and the gain is the textbook `10 log10 N` dB. At a single frequency it depends on the code, and the app shows both numbers.

The error probability for a user alone with the jammer is the average over the phase, computed numerically:

```
P = (1/π) ∫_0^π Q( (A + √(2J) |C(f)| cos θ) / σ ) dθ
```

**Example.** `N = 63` gives 18.0 dB. A jammer 10 dB above the user ends up 8 dB below it.

## Delayed users

If user k is late by `d` whole chips, the interval of user 1 contains the last `d` chips of its previous bit and the first `N − d` of the current one. The two bits are independent, so for user 1 the link is equivalent to a synchronous one where user k counts as two users, with codes that are zero outside their part. The formulas above then hold unchanged. The decorrelator built on this window is the "one-shot" one: it sees a single bit interval, and it does not exist when the pieces are linearly dependent.

The largest leak of user k into user 1 is `|ρ_previous| + |ρ_current|`, the two partial correlations. With delays:

- Some pairs of Walsh codes become identical (leak 100%), others stay below 7% for `N = 32`. Orthogonality in step says nothing about the other delays.
- No pair of the 33 Gold codes, at any delay, leaks more than 17/31 = 55%. This is computed over all pairs by the test suite.

Gold codes are therefore not better for every pair: they are the ones without a disastrous case.

## Simulation

Every point is a chip-level Monte Carlo simulation: bits, chips, sum, noise, matched filters, detector. All detectors see the same received signal. A detector stops at the first block with at least 100 errors for user 1 and 20,000 bits, or at 1,000,000 bits.

Error bars are 95% Wilson intervals [8]. With fewer than 5 errors the app shows an upper limit instead of an estimate. The tests, which make many comparisons at once, use 99.99% intervals.

Random numbers come from xoshiro128** [9] with a visible seed. Logarithm and exponential are computed with basic arithmetic only, so a shared link gives the same counts in every browser.

## Neural network

A multilayer perceptron with two hidden layers of 32 tanh neurons and one output per user. The inputs are the matched-filter outputs, scaled to unit power. It is trained with binary cross-entropy and Adam [10] on 4,000 batches of 256 fresh simulated intervals, each at a random Eb/N0 between 0 and 10 dB. It sees the transmitted bits during training, but never the codes, the amplitudes or the noise level.

The idea is not new: neural networks for CDMA multiuser detection were compared with the matched filter and the optimal detector in 1992 [6]. DeepSIC [11] is a modern take that builds the network around interference cancellation.

## Assumptions

Synchronous users except where delays are stated (and then whole chips), BPSK, additive white Gaussian noise, no fading or multipath. The classical detectors know codes, amplitudes and noise level exactly. Real systems must estimate them, and lose some performance in doing so.
