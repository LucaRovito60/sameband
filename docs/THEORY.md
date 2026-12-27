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

## The BER checker

The [checker](https://lucarovito60.github.io/sameband/#check) takes counts `(Eb/N0, errors e, bits n)` from someone else's simulation and compares them with an exact curve `p(Eb/N0)`.

**Curves.** BPSK and QPSK with Gray mapping: `Q(√(2γ))`, with `γ = Eb/N0`. 16-QAM with Gray mapping, with `a = √(0.8γ)`: `¾ Q(a) + ½ Q(3a) − ¼ Q(5a)` [13]. Symbol error rate: `1 − (1 − q)²`, where `q` is the error probability on one axis, `Q(√(2γ))` for QPSK and `1.5 Q(a)` for 16-QAM. CDMA: the formulas above, with the codes, amplitudes and user given. The Python reference finds the same 16-QAM values in another way, by adding the probabilities of all decision regions.

**One point.** If the simulation is right, `e` is binomial with parameters `n` and `p`. The p-value is twice the smaller of `P(X ≤ e)` and `P(X ≥ e)`, computed exactly [12].

**The whole curve.** Two tests, each with half of the risk:

1. the smallest p-value among the `m` points, times `m`: it finds one point that is far off;
2. Fisher's combination [14] of the one-sided p-values, once per side: it finds a small deviation in the same direction everywhere.

The p-value of the curve is twice the smaller of the two, and the curve is rejected below 1%. Each step can only overstate the p-value, so with independent bits and a fixed `n` the false alarms are at most 1%.

**Stopping after a number of errors.** Many simulators fix `e` and let `n` vary. The probability of needing at most `n` bits for `e` errors is the probability of at least `e` errors in `n` bits, so the upper tail is the same number. The probability of needing at least `n` bits is `P(X_{n−1} ≤ e − 1)`, which is smaller than the binomial `P(X_n ≤ e)`. So the binomial test remains valid. Simulators that work in blocks go a little past the target: this case is measured, not proved.

**16-QAM.** The two bits on one axis share the same noise, so their errors are not independent. From the exact probabilities, the variance of the count is below the binomial one above about −6 dB (0.87 of it at 0 dB), which makes the test cautious, and up to 1.09 times larger at −10 dB.

**Measured false alarms**, on 3,000 correct curves per row, simulated symbol by symbol:

| Case                                                         | False alarms |
| ------------------------------------------------------------ | ------------ |
| QPSK, fixed number of bits                                   | 16 (0.5%)    |
| QPSK, stop at the 30th error                                 | 20 (0.7%)    |
| QPSK, stop after the block of 100 bits with the 30th error   | 15 (0.5%)    |
| QPSK, same with blocks of 300 bits                           | 18 (0.6%)    |
| 16-QAM, fixed number of bits                                 | 19 (0.6%)    |
| 16-QAM, stop after the block of 100 bits with the 30th error | 17 (0.6%)    |
| 16-QAM between −10 and −8 dB, fixed number of bits           | 26 (0.9%)    |

With another seed the last row gave 33 (1.1%).

**Offset.** The curve is moved by `δ` dB until the likelihood of the counts is largest. The 95% interval holds the values of `δ` whose log-likelihood ratio stays below 3.84 / 2. It covered the true value in 288 of 300 correct curves. The checker says "compatible" only when this interval lies within ±1 dB; otherwise the check is called weak.

**Known mistakes.** Each one is an exact curve, tested like the theory. All those with p ≥ 1% are shown, so the true one is dropped at most once in 100 times.

| Mistake                                | Effect on the curve                                      |
| -------------------------------------- | -------------------------------------------------------- |
| Eb/N0 used as Es/N0                    | worse by `10 log₁₀(bits per symbol)`                     |
| Noise variance times or over 2         | worse or better by 3.01 dB                               |
| Symbol errors reported as bit errors   | symbol error rate in place of BER                        |
| Natural binary mapping instead of Gray | about 1.5 times (QPSK) or 1.33 times (16-QAM) the errors |
| No fading in the simulation            | the AWGN curve in place of the Rayleigh one              |
| Eb/N0 applied to a single chip         | better by `10 log₁₀ N`                                   |
| Noise scaled for chips of power 1      | worse by `10 log₁₀ N`                                    |

With MMSE, the wrong noise level is assumed to reach the detector too. The tests switch on each mistake in a separate Python simulator (`reference/link_simulator.py`) that contains no error-rate formula. Some mistakes give identical curves, such as the first two for QPSK: the checker shows both.

**Natural binary mapping.** If the points are numbered 00, 01, 10, 11 in order, some neighbours differ in two bits. With `q = Q(√(2γ))`, QPSK then has `P = 1.5 q − q²`; 16-QAM has `P = Q(a) − ¼ Q(3a) + ¼ Q(5a)`. Errors come in pairs, so the count varies up to 1.67 times (QPSK) or 1.5 times (16-QAM) more than a binomial. The test divides errors and bits by this factor. Without the correction the true answer would be dropped in 224 of 3,000 curves; with it, in 16.

**Libraries written by others.** The checker was also tried on counts from two open-source libraries, with 10 seeds for QPSK and 10 for 16-QAM (`reference/external_libraries.py`).

| Simulator                                       | Answer                                       | Runs     |
| ----------------------------------------------- | -------------------------------------------- | -------- |
| komm 0.38.0, Gray labels                        | compatible                                   | 20 of 20 |
| CommPy 0.6.0, as documented                     | not compatible; natural mapping fits         | 20 of 20 |
| CommPy 0.6.0, points put in Gray order          | compatible                                   | 20 of 20 |
| CommPy 0.6.0, Eb/N0 passed where it expects SNR | not compatible; no single known mistake fits | 20 of 20 |

CommPy is not wrong: its noise level is right, and its modems simply number the points in binary order. This cause was missing from the list until this trial, and the checker had answered that no known mistake explained the counts.

**Rayleigh fading.** Every symbol is multiplied by its own complex Gaussian gain of mean power 1, known to the receiver, so its Eb/N0 is exponential around the mean `γ`. The average of `Q(√(cg))` over an exponential `g` of mean `γ` is `½ (1 − √(cγ / (2 + cγ)))` [15]; putting it in place of each `Q` above gives the bit error rates, with `c = 2` for BPSK and QPSK and `c = 0.8, 7.2, 20` for 16-QAM. Symbol error rates and natural mapping are integrated numerically. The Python reference obtains every value in another way, from sums over decision regions and a different integral, and agrees to 1e-9.

The bits of a symbol share its gain, so in a deep fade they fail together and the count varies more than a binomial. The checker computes the exact variance and divides errors and bits by the excess, as for natural mapping. False alarms on 3,000 correct curves per row:

| Case                                                          | With the correction | Without |
| ------------------------------------------------------------- | ------------------- | ------- |
| QPSK, 0 to 15 dB, 2,000 bits per point                        | 13                  | 41      |
| 16-QAM, 0 to 15 dB, 2,000 bits per point                      | 7                   | 81      |
| QPSK, 0 to 15 dB, stop after the block with the 30th error    | 9                   | 34      |
| 16-QAM, 0 to 15 dB, stop after the block with the 30th error  | 13                  | 66      |
| 16-QAM, 20 to 30 dB, stop after the block with the 10th error | 7                   | 93      |

The correction is not an exact test: it matches the variance, not the whole distribution, and the table is what supports it. If one gain lasts for several symbols, errors come in longer bursts and the test does not hold.

**How many bits.** To fall within `±ε` of the true rate 95 times in 100, a point needs about `n = v (1.96/ε)² (1 − p)/p` bits, where `v` is the excess variance, 1 for AWGN. That is about 96 errors for ±20%. In simulations of four cases, 94.9% to 95.9% of the estimates were within the precision asked for.

**Python programs.** The page writes a program for the scenario chosen. The tests cover BPSK, QPSK and 16-QAM with and without fading, and CDMA with three detectors: each program was run, its counts pass the checker, and the theory it prints agrees with the page. `npm run scripts` runs them again.

**Example.** QPSK at 0 dB, 3,272 errors in 20,000 bits: 16.4%, against 7.9% in theory. With 3.01 dB less, `Q(√(2 · 0.5)) = Q(1) = 15.9%`, which is compatible.

## GPS on real recordings

GPS satellites share one frequency and are told apart by their codes: DS-CDMA, with codes of 1,023 chips sent a thousand times a second [16]. The page runs a small receiver on two recordings made by others ([sources and licences](../public/gps/SOURCES.md)).

**Search.** For every Doppler shift from −6 to +6 kHz in steps of 250 Hz, the recording is multiplied by the code at every delay, one code period (1 ms) at a time. The squared magnitudes of the periods are added, so that the unknown data bits, which flip the sign, do no harm. The level of a code is its highest point divided by the median of the same row, in dB. The recordings are 10 ms and 100 ms long here, and levels at different lengths can't be compared.

**The bar.** Nine Gold codes of the same family that belong to no GPS satellite go through the same search. A satellite counts as found if it beats the best of them by 3 dB. The margin is the same in every scene: the bar moves with the interference, the rule does not.

**Burying it.** White Gaussian noise is added until the total power of the recording is up to 15 dB higher, and satellite 12 is looked for at its own Doppler shift with 1 to 32 periods. More periods do not raise the peak above the typical level: they calm the noise, so that the best wrong code falls and the margin grows. The satellite counts as found if its highest point is within one sample of the right delay and beats the best of the nine unused codes by 3 dB. How often that happens, over 200 draws of noise:

| Total power | 1 ms | 2 ms | 5 ms | 10 ms | 20 ms | 32 ms |
| ----------- | ---- | ---- | ---- | ----- | ----- | ----- |
| +6 dB       | 14%  | 92%  | 100% | 100%  | 100%  | 100%  |
| +9 dB       | 0%   | 14%  | 83%  | 100%  | 100%  | 100%  |
| +12 dB      | 0%   | 0%   | 8%   | 51%   | 97%   | 100%  |
| +15 dB      | 0%   | 0%   | 0%   | 3%    | 4%    | 15%   |

**Removing a satellite.** This is successive interference cancellation on a real signal. The Doppler shift is refined from the phase of the correlations, the delay by making an early and a late copy of the code equally strong. Then, for every code period, one complex amplitude is estimated and the replica subtracted. A real receiver rounds the edges of the chips, so the same is done with copies half a chip early and late. On 100 ms of the dish recording:

|                           | Before      | After                            |
| ------------------------- | ----------- | -------------------------------- |
| Best of nine unused codes | 8.2 dB      | 2.6 dB                           |
| Satellites over the bar   | 6 (27.2 dB) | 19 (11.9), 14 (6.6) and 11 (6.0) |

Satellite 19 was at 10.9 dB before, just under a bar of 11.2. In three other stretches of the original three seconds, 14 and 19 are found every time and 11 twice out of three. Satellite 22 stays just under the bar and is not claimed.

**The satellite that is wrong.** The delay of a code gives the distance to the satellite, but only up to a whole period: 300 km. Two steps solve this without a starting point. The Doppler shifts and the orbits give a position good to about a kilometre, with the antenna assumed at sea level. Then least squares on the delays finds five unknowns: three coordinates, the receiver's clock, and the error of the time given, which moves the satellites. This is known as coarse-time positioning in assisted GPS [17]. The orbits are those the satellites broadcast that day, from a public archive, and the time comes with the recording; an error of 30 s changes nothing.

With seven satellites and five unknowns, two degrees of freedom are left to judge the answer. The residuals are 134 m rms with all seven, between 40 and 142 m without any of the good ones, and 0.7 m without satellite 11. In the archive, satellite 11 is the only one of the seven with a health code other than 0. Small residuals mean that the measurements agree, not that the position is exact: only the lower atmosphere is modelled, the ionosphere is not, and an error of tens of metres is to be expected. The page gives the area, not the coordinates.

**A second check, from the Doppler shifts.** The delays place the antenna; the Doppler shifts only give the first guess. So once the antenna is placed, the shifts can be compared with what the orbits predict for an antenna standing still there: the rate of change of the pseudorange, times `−f/c` with `f` = 1575.42 MHz. One number is fitted, the offset shared by all satellites, which is the tuning error of the radio. On this recording it is 2,316 Hz, 1.5 parts per million. What is left for the seven satellites is between −0.5 and +0.6 Hz, out of shifts from −2.6 to +2.7 kHz: 0.6 Hz is 11 cm/s along the line of sight. Satellite 11 is at −0.3 Hz like the others, so its fault does not show in its motion along the line of sight. The reference computes the same shifts another way, from velocities in a frame that does not turn with the Earth, and the two agree within 0.05 Hz. The antenna is assumed still, and the small periodic relativistic term of the satellite clocks, about 0.01 Hz, is left out.

**The time.** Following the code period by period for three seconds shows the data bits, 20 ms each. The message is cut into words of 30 bits, six of which are parity checks. The page looks for the start marker followed by three words whose checks all pass. The second word holds the time of the week, the third the week number modulo 1,024. The page adds two things of its own: the latest cycle of 1,024 weeks that is not in the future, and the 18 seconds between GPS time and UTC.

**Your own recording.** A strong steady tone leaves a regular pattern in the correlation with some codes, and the best of nine unused codes does not always cover it: in simulation, tones well above the noise made satellites appear that were not there. So the page first adds up the power of all narrow lines and compares it with the noise in 1,023 kHz, the band where the code spreads a tone. Above a ratio of 1 the file is not searched. The two recordings used here are at −3.6 and −24 dB. In 395 simulated files under the limit, with one to three steady, swept or modulated tones, 10 to 100 ms and three sample rates, no code came closer than 1.5 dB to being found by mistake. Files where every sample is equal, or whose numbers don't look like radio, are refused too.

**How it is checked.** `reference/gps_reference.py` is a separate receiver in NumPy: codes from delays instead of register taps, a shifted signal instead of a shifted spectrum, one joint fit instead of successive ones, parity from bit masks. The levels agree within 0.05 dB in the plain searches and 0.3 dB after the removal, and the residuals within 0.1 m for the same delays. The tests also check that pure noise contains no satellite, that a synthetic one 20 dB below the noise is found where it was put, and that one wrong bit in the message is enough to refuse the time.

## Neural network

A multilayer perceptron with two hidden layers of 32 tanh neurons and one output per user. The inputs are the matched-filter outputs, scaled to unit power. It is trained with binary cross-entropy and Adam [10] on 4,000 batches of 256 fresh simulated intervals, each at a random Eb/N0 between 0 and 10 dB. It sees the transmitted bits during training, but never the codes, the amplitudes or the noise level.

The idea is not new: neural networks for CDMA multiuser detection were compared with the matched filter and the optimal detector in 1992 [6]. DeepSIC [11] is a modern take that builds the network around interference cancellation.

## Assumptions

For everything simulated: synchronous users except where delays are stated (and then whole chips), BPSK, additive white Gaussian noise, no fading or multipath. The classical detectors know codes, amplitudes and noise level exactly. Real systems must estimate them, and lose some performance in doing so.
