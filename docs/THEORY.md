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

- **Walsh–Hadamard**, `N` a power of two: orthogonal, `R = I`, as long as users are synchronous. The app gives out the all-ones code last, because it does not spread.
- **Gold** [7], `N = 31`, from the preferred pair `x⁵+x²+1` and `x⁵+x⁴+x³+x²+1`: 33 codes whose periodic cross-correlations take only the values −9, −1 and 7 (before dividing by 31).
- **Random**: independent `±1` chips from a seeded generator.

## Simulation

Every point is a chip-level Monte Carlo simulation: bits, chips, sum, noise, matched filters, detector. All detectors see the same received signal. A detector stops at the first block with at least 100 errors for user 1 and 20,000 bits, or at 1,000,000 bits.

Error bars are 95% Wilson intervals [8]. With fewer than 5 errors the app shows an upper limit instead of an estimate. The tests, which make many comparisons at once, use 99.99% intervals.

Random numbers come from xoshiro128** [9] with a visible seed. Logarithm and exponential are computed with basic arithmetic only, so a shared link gives the same counts in every browser.

## Neural network

A multilayer perceptron with two hidden layers of 32 tanh neurons and one output per user. The inputs are the matched-filter outputs, scaled to unit power. It is trained with binary cross-entropy and Adam [10] on 4,000 batches of 256 fresh simulated intervals, each at a random Eb/N0 between 0 and 10 dB. It sees the transmitted bits during training, but never the codes, the amplitudes or the noise level.

The idea is not new: neural networks for CDMA multiuser detection were compared with the matched filter and the optimal detector in 1992 [6]. DeepSIC [11] is a modern take that builds the network around interference cancellation.

## Assumptions

Synchronous users, BPSK, additive white Gaussian noise, no fading or multipath. The classical detectors know codes, amplitudes and noise level exactly. Real systems must estimate them, and lose some performance in doing so.
