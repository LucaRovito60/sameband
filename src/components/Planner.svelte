<script lang="ts">
  import { planPoint } from '../core/checker/plan';
  import { theoryLaw, type Scenario } from '../core/checker/scenarios';
  import { SingularMatrixError } from '../core/matrix';
  import { formatBer, formatCount } from '../lib/format';
  import { MAX_SCRIPT_BITS, pythonScript } from '../lib/pythonScript';

  interface Props {
    /** Null while the scenario in the form is not valid. */
    scenario: Scenario | null;
    codes: number[][];
    onsave: (name: string, type: string, text: string) => void;
  }
  let { scenario, codes, onsave }: Props = $props();

  const MAX_ROWS = 40;
  let precision = $state(0.2);
  const faded = $derived(
    scenario !== null && scenario.kind !== 'cdma' && scenario.channel === 'rayleigh',
  );
  // Fading curves fall slowly, so they are drawn over a wider range. Editable.
  let from = $state<number | null>(0);
  let to = $derived<number | null>(faded ? 30 : 10);
  let step = $derived<number | null>(faded ? 5 : 2);

  const grid = $derived.by((): number[] | null => {
    if (from === null || to === null || step === null) return null;
    if (![from, to, step].every(Number.isFinite) || step <= 0 || to < from) return null;
    if (Math.max(Math.abs(from), Math.abs(to)) > 60) return null;
    const count = Math.floor((to - from) / step + 1e-9) + 1;
    if (count > MAX_ROWS) return null;
    return Array.from({ length: count }, (_, i) => Number((from! + i * step!).toFixed(6)));
  });
  const rows = $derived.by(() => {
    if (!scenario || !grid) return null;
    try {
      const law = theoryLaw(scenario);
      return grid.map((ebN0Db) => planPoint(law, ebN0Db, precision));
    } catch (error) {
      if (error instanceof SingularMatrixError) return null;
      throw error;
    }
  });
  const targetErrors = $derived(rows ? Math.ceil(Math.max(...rows.map((r) => r.errors))) : 0);
  const program = $derived(
    scenario && grid && rows ? pythonScript({ scenario, codes, ebN0Db: grid, targetErrors }) : null,
  );
  const cut = $derived(rows?.filter((r) => r.bits > MAX_SCRIPT_BITS) ?? []);
  const bits = (n: number) =>
    n < 1e6
      ? formatCount(n)
      : n < 1e9
        ? `${(n / 1e6).toPrecision(3)} million`
        : n < 1e12
          ? `${(n / 1e9).toPrecision(3)} billion`
          : 'over a trillion';

  let copied = $state(false);
  async function copy() {
    await navigator.clipboard.writeText(program!);
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }
</script>

<section class="panel" aria-labelledby="plan">
  <h2 id="plan" tabindex="-1">Simulate it right</h2>
  <p>
    For the scenario chosen in the form: how many bits each point needs, and a commented Python
    program that simulates it and prints counts to paste here.
  </p>
  <div class="fields">
    <label>
      Precision wanted
      <select bind:value={precision}>
        <option value={0.5}>±50%, a quick look</option>
        <option value={0.2}>±20%, a good plot</option>
        <option value={0.1}>±10%</option>
        <option value={0.05}>±5%, to compare close curves</option>
      </select>
    </label>
    <label>Eb/N0 from, dB <input type="number" step="any" bind:value={from} /></label>
    <label>to, dB <input type="number" step="any" bind:value={to} /></label>
    <label>step, dB <input type="number" step="any" min="0" bind:value={step} /></label>
  </div>
  {#if !scenario}
    <p>The scenario in the form needs a fix first.</p>
  {:else if !grid}
    <p>Write a range within −60 and 60 dB, a positive step, and at most {MAX_ROWS} points.</p>
  {:else if !rows}
    <p>The decorrelator does not exist for these codes.</p>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
    <div class="scroll" tabindex="0" role="region" aria-label="Bits needed at every point">
      <table>
        <thead>
          <tr>
            <th scope="col">Eb/N0</th>
            <th scope="col">Exact BER</th>
            <th scope="col">Errors to expect</th>
            <th scope="col">Bits to simulate</th>
          </tr>
        </thead>
        <tbody>
          {#each rows as r (r.ebN0Db)}
            <tr>
              <th scope="row">{String(r.ebN0Db).replace('-', '−')} dB</th>
              <td>{formatBer(r.rate)}</td>
              <td>{formatCount(Math.round(r.errors))}</td>
              <td>{bits(r.bits)}</td>
            </tr>
          {/each}
        </tbody>
      </table>
    </div>
    <p class="soft">
      With these bits the measured rate falls within ±{100 * precision}% of the exact one 95 times
      in 100. The precision comes from the errors, not from the bits.
      {#if faded}
        With fading, the bits of a symbol tend to fail together, so more errors are needed.
      {/if}
    </p>
    <div class="actions">
      <button class="primary" onclick={copy}>
        {copied ? 'Program copied' : 'Copy the Python program'}
      </button>
      <button onclick={() => onsave('simulate_ber.py', 'text/x-python', program!)}>
        Save as .py
      </button>
    </div>
    <p class="soft">
      It needs only NumPy, and stops each point after the block with error {targetErrors}.
      {#if cut.length > 0}
        It also stops at 20 million bits per point: from {String(cut[0].ebN0Db).replace('-', '−')} dB
        up that comes first, and the precision will be lower.
      {/if}
    </p>
    <details>
      <summary>Read the program</summary>
      <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
      <pre tabindex="0" role="region" aria-label="Python program">{program}</pre>
    </details>
  {/if}
</section>

<style>
  .fields {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    align-items: end;
    gap: 0.8rem;
  }
  label {
    display: grid;
    gap: 0.35rem;
  }
  label:first-child {
    grid-column: 1 / -1;
  }
  select,
  input {
    width: 100%;
    min-width: 0;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  pre {
    max-height: 30rem;
    overflow: auto;
    margin: 0.75rem 0 0;
    padding: 1rem;
    background: var(--page);
    border-radius: 4px;
    font:
      0.875rem/1.5 ui-monospace,
      Menlo,
      Consolas,
      monospace;
  }
  h2:focus {
    outline: none;
  }
  @media (min-width: 48rem) {
    .fields {
      grid-template-columns: 2fr 1fr 1fr 1fr;
    }
    label:first-child {
      grid-column: auto;
    }
  }
</style>
