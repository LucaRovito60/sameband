# Where these files come from

Made by `reference/pack_recordings.py` from the originals below. All recordings are I and Q
samples, one after the other, centred on 1575.42 MHz.

## patch-33ms.i8

The first 32.768 ms of
[Recording of GPS L1 signals](https://doi.org/10.5281/zenodo.6394603) by Daniel Estévez,
27 March 2022, licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/).
4 MS/s, small patch antenna.
Changes: cut to length, and converted from 16-bit to 8-bit integers (divided by 48 and rounded).

## dish-100ms.i8 and dish-3s.i1

From `dish_recording_1.dat` in
[ohmdsp/gps-acquisition](https://github.com/ohmdsp/gps-acquisition) by David Ohm, taken on
27 December 2026 at commit `c78d7c535b4a0661f9fef8a34c850645ae44df66`. 2 MS/s, dish antenna,
14 February 2026.
Changes: the first is cut to 100 ms; the second keeps only the sign of every number, one bit each.
That repository is under the MIT License:

> MIT License
>
> Copyright (c) 2026 David Ohm
>
> Permission is hereby granted, free of charge, to any person obtaining a copy
> of this software and associated documentation files (the "Software"), to deal
> in the Software without restriction, including without limitation the rights
> to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
> copies of the Software, and to permit persons to whom the Software is
> furnished to do so, subject to the following conditions:
>
> The above copyright notice and this permission notice shall be included in all
> copies or substantial portions of the Software.
>
> THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
> IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
> FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
> AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
> LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
> OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
> SOFTWARE.

## orbits.json

Orbits broadcast by seven satellites on 27 March 2022, from the merged file of the International
GNSS Service distributed by [BKG](https://igs.bkg.bund.de/root_ftp/IGS/BRDC/2022/086/), and the
time at which the first recording starts, from its metadata.

## land.json

Coastlines from [Natural Earth](https://www.naturalearthdata.com/), 1:110m land, public domain,
rounded to a tenth of a degree.
