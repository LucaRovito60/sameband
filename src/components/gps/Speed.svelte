<script lang="ts">
  import { L1_HZ } from '../../core/gps/cacode';
  import { LIGHT_SPEED, type Vector } from '../../core/gps/orbit';
  import { dopplerCheck, type Measure } from '../../core/gps/position';

  interface Props {
    measures: Measure[];
    /** Where the delays put the antenna, and when. */
    position: Vector;
    timeS: number;
    /** The satellite the delays ruled out. */
    leftOut: number;
  }
  let { measures, position, timeS, leftOut }: Props = $props();

  const check = $derived(dopplerCheck(measures, position, timeS));
  const rows = $derived(
    measures.map((m, i) => ({
      prn: m.orbit.prn,
      measured: m.dopplerHz,
      predicted: check.predictedHz[i],
      left: check.residualsHz[i],
    })),
  );
  const worst = $derived(Math.max(...check.residualsHz.map(Math.abs)));
  const span = $derived.by(() => {
    const all = rows.flatMap((r) => [r.measured, r.predicted]);
    const low = Math.floor(Math.min(...all) / 1000) * 1000;
    const high = Math.ceil(Math.max(...all) / 1000) * 1000;
    return { low, high };
  });
  const at = (hz: number) => `${(100 * (hz - span.low)) / (span.high - span.low)}%`;
  const ticks = $derived(
    Array.from({ length: (span.high - span.low) / 1000 + 1 }, (_, i) => span.low + i * 1000),
  );
  const whole = (hz: number) => Math.round(hz).toLocaleString('en').replace('-', '−');
  const signed = (hz: number) => `${hz < 0 ? '−' : '+'}${Math.abs(hz).toFixed(1)}`;
  const ppm = $derived(Math.abs(check.offsetHz / L1_HZ) * 1e6);
  /** Speed along the line of sight that one hertz stands for (m/s). */
  const METRES_PER_HZ = LIGHT_SPEED / L1_HZ;
</script>

<div class="speed">
  <h3>Second check: how fast they move</h3>
  <p>
    A satellite coming closer is heard higher in frequency, one moving away lower. The orbits say
    what each shift should be for an antenna standing still at the point just found.
  </p>
  <div class="scroll">
    <table>
      <thead>
        <tr>
          <th scope="col">Satellite</th>
          <th scope="col" class="num wide">From the orbit</th>
          <th scope="col" class="num wide">Measured</th>
          <th scope="col" class="track" aria-hidden="true">
            <span class="scale">
              {#each ticks as tick (tick)}
                <span class={{ odd: (tick / 1000) % 2 !== 0 }} style:left={at(tick)}>
                  {String(tick / 1000).replace('-', '−')}
                </span>
              {/each}
            </span>
          </th>
          <th scope="col" class="num">Left over</th>
        </tr>
      </thead>
      <tbody>
        {#each rows as row (row.prn)}
          <tr>
            <th scope="row">{row.prn}</th>
            <td class="num wide">{whole(row.predicted)} Hz</td>
            <td class="num wide">{whole(row.measured)} Hz</td>
            <td class="track" aria-hidden="true">
              <span class="rail">
                <span
                  class="shift"
                  style:left={at(Math.min(row.predicted, row.measured))}
                  style:width="{(100 * Math.abs(row.measured - row.predicted)) /
                    (span.high - span.low)}%"
                ></span>
                <span class="mark orbit" style:left={at(row.predicted)}></span>
                <span class="mark heard" style:left={at(row.measured)}></span>
              </span>
            </td>
            <td class="num">{signed(row.left)} Hz</td>
          </tr>
        {/each}
      </tbody>
    </table>
  </div>
  <p class="keys soft" aria-hidden="true">
    <span><i class="mark orbit"></i> from the orbit</span>
    <span><i class="mark heard"></i> measured</span>
    <span>scale in kHz</span>
  </p>
  <div class="story">
    <p class="result">
      Every satellite is off by the same {whole(check.offsetHz)} Hz. Take that away and they agree with
      their orbits to {worst.toFixed(1)} Hz.
    </p>
    <p>
      The shared part is this radio’s own tuning error, {ppm.toFixed(1)} parts per million. What is left,
      {worst.toFixed(1)} Hz, is {(worst * METRES_PER_HZ * 100).toFixed(0)} cm per second, for satellites
      that move at almost 4 km per second.
      {#if rows.some((r) => r.prn === leftOut)}
        Satellite {leftOut} agrees too: whatever is wrong with it shows in its delay, not in how it moves
        along our line of sight.
      {/if}
    </p>
  </div>
  <p class="soft">
    One number is fitted here, the shared offset, so {rows.length} satellites leave {rows.length -
      1}
    checks. The delays placed the antenna; the Doppler shifts only gave the first guess.
  </p>
</div>

<style>
  .speed {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1rem;
    margin-top: 1.5rem;
  }
  h3 {
    font-size: 1.375rem;
  }
  /* On a phone the picture says what the two columns of numbers say. */
  @media (max-width: 40rem) {
    .wide,
    .odd {
      display: none;
    }
    .track {
      width: 60%;
    }
  }
  th,
  td {
    white-space: nowrap;
  }
  tbody th {
    font-weight: 700;
  }
  .num {
    text-align: right;
  }
  .track {
    width: 45%;
    padding-inline: 1rem;
  }
  .scale,
  .rail {
    position: relative;
    display: block;
    height: 1.25rem;
  }
  .scale span {
    position: absolute;
    transform: translateX(-50%);
    font-size: 0.8125rem;
  }
  .rail {
    background: linear-gradient(var(--line), var(--line)) center / 100% 1px no-repeat;
  }
  .shift {
    position: absolute;
    top: calc(50% - 1px);
    height: 2px;
    background: var(--others);
  }
  .mark {
    position: absolute;
    top: 50%;
    width: 0.75rem;
    height: 0.75rem;
    margin: -0.375rem 0 0 -0.375rem;
    border: 2px solid var(--ink);
    border-radius: 50%;
    background: var(--band);
  }
  .mark.heard {
    border-color: var(--user1);
    background: var(--user1);
  }
  .keys {
    display: flex;
    flex-wrap: wrap;
    gap: 0.25rem 1.5rem;
    max-width: none;
    font-size: 0.875rem;
  }
  .keys .mark {
    position: static;
    display: inline-block;
    margin: 0 0.3rem 0 0;
    vertical-align: -0.05em;
  }
</style>
