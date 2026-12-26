<script lang="ts">
  import { diagnose, type Diagnosis } from '../core/checker/diagnose';
  import type { Scenario } from '../core/checker/scenarios';
  import { SingularMatrixError } from '../core/matrix';
  import {
    checkToHash,
    describeCause,
    EMPTY_INPUT,
    InputError,
    MAX_CHECK_USERS,
    parseCodes,
    parsePoints,
    parseScenario,
    toCsv,
    toJson,
    type CheckInput,
    type Example,
  } from '../lib/checker';
  import { EXAMPLES } from '../lib/checkerExamples';
  import { formatBer, formatCount } from '../lib/format';
  import CheckChart from './CheckChart.svelte';
  import ChipEdge from './ChipEdge.svelte';
  import OffsetRuler from './OffsetRuler.svelte';
  import Planner from './Planner.svelte';

  interface Props {
    /** What the link asks for; an example is shown when it is empty. */
    initial: Partial<CheckInput>;
    onchange: (hash: string) => void;
    onshare: () => void;
    copied: boolean;
  }
  let { initial, onchange, onshare, copied }: Props = $props();

  // The page is created again for every new link, so only the first value matters.
  // svelte-ignore state_referenced_locally
  const start = initial.data ? initial : EXAMPLES[0].input;
  // svelte-ignore state_referenced_locally
  let example = $state<string | null>(initial.data ? null : EXAMPLES[0].name);
  let input = $state<CheckInput>({ ...EMPTY_INPUT, ...start });

  function open(chosen: Example) {
    input = { ...EMPTY_INPUT, ...chosen.input };
    example = chosen.name;
  }

  type Outcome =
    { result: Diagnosis; scenario: Scenario; problem: null } | { result: null; problem: string };
  const outcome = $derived.by((): Outcome => {
    try {
      const points = parsePoints(input.data);
      const scenario = parseScenario(input);
      return { result: diagnose(points, scenario), scenario, problem: null };
    } catch (error) {
      if (error instanceof InputError) return { result: null, problem: error.message };
      if (error instanceof SingularMatrixError) {
        return {
          result: null,
          problem:
            'The decorrelator does not exist for these codes: some of them are linearly dependent.',
        };
      }
      throw error;
    }
  });

  /** What the planner needs: it works before there is any point to check. */
  const plan = $derived.by((): { scenario: Scenario | null; codes: number[][] } => {
    try {
      const scenario = parseScenario(input);
      const codes = input.kind === 'cdma' ? parseCodes(input.codes, input.layout) : [];
      return { scenario, codes };
    } catch (error) {
      if (error instanceof InputError) return { scenario: null, codes: [] };
      throw error;
    }
  });

  function showPlan() {
    const title = document.getElementById('plan');
    title?.focus({ preventScroll: true });
    title?.scrollIntoView();
  }

  $effect(() => onchange(checkToHash($state.snapshot(input))));

  const db = (value: number, digits = 2) =>
    `${value < 0 ? '−' : '+'}${Math.abs(value).toFixed(digits)}`;
  const chance = (p: number) => (p < 0.0001 ? 'less than 1 in 10,000' : `at most ${percent(p)}`);
  const percent = (p: number) => `${(100 * p).toFixed(p < 0.001 ? 2 : 1)}%`;
  const HEADLINES = {
    compatible: 'Compatible with theory',
    weak: 'Compatible, but a weak check',
    incompatible: 'Not compatible with theory',
  };
  const POINT_VERDICTS = {
    compatible: 'compatible',
    incompatible: 'not compatible',
    'few-errors': 'too few errors',
  };

  async function openFile(event: Event & { currentTarget: HTMLInputElement }) {
    const field = event.currentTarget;
    const file = field.files?.[0];
    if (!file) return;
    input.data = file.size > 1_000_000 ? '' : await file.text();
    example = null;
    field.value = '';
  }

  function save(name: string, type: string, text: string) {
    const url = URL.createObjectURL(new Blob([text], { type }));
    const link = document.createElement('a');
    link.href = url;
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
</script>

<main>
  <div class="band">
    <div class="wrap intro">
      <h1 tabindex="-1">Is your BER curve right?</h1>
      <p>
        Paste the points of your own simulation. They are tested against the exact theory, and
        against the curves that known mistakes would give. Nothing leaves your browser.
      </p>
      <button onclick={showPlan}>No simulation yet? Get a correct one in Python</button>
    </div>
  </div>
  <ChipEdge />
  <div class="wrap columns">
    <section class="panel form" aria-label="Your simulation">
      <div class="field">
        <span id="examples">Try an example, or write your own below</span>
        <div class="examples" role="group" aria-labelledby="examples">
          {#each EXAMPLES as e (e.name)}
            <button aria-pressed={example === e.name} onclick={() => open(e)}>{e.name}</button>
          {/each}
        </div>
      </div>
      <div class="field">
        <label for="kind">What you simulated</label>
        <select id="kind" bind:value={input.kind} onchange={() => (example = null)}>
          <option value="bpsk">BPSK</option>
          <option value="qpsk">QPSK, Gray mapping</option>
          <option value="qam16">16-QAM, Gray mapping</option>
          <option value="cdma">Synchronous CDMA, BPSK, your codes</option>
        </select>
      </div>
      {#if input.kind !== 'cdma'}
        <div class="field">
          <label for="channel">Channel</label>
          <select id="channel" bind:value={input.channel} onchange={() => (example = null)}>
            <option value="awgn">White Gaussian noise (AWGN)</option>
            <option value="rayleigh">Rayleigh fading and noise</option>
          </select>
          {#if input.channel === 'rayleigh'}
            <p class="soft">
              Every symbol must have its own random gain, and the receiver must know it. Eb/N0 is
              the average. If one gain lasts for many symbols, errors come in bursts and this test
              does not hold.
            </p>
          {/if}
        </div>
      {/if}
      <div class="field">
        <label for="data">Points, one per line: Eb/N0 (dB), errors, bits</label>
        <textarea
          id="data"
          rows="6"
          spellcheck="false"
          autocomplete="off"
          placeholder="0 786 10000"
          bind:value={input.data}
          oninput={() => (example = null)}></textarea>
        <label class="button file">
          Open a CSV file
          <input
            class="visually-hidden"
            type="file"
            accept=".csv,.txt,.tsv,text/plain,text/csv"
            onchange={openFile}
          />
        </label>
      </div>
      {#if input.kind === 'cdma'}
        <div class="field">
          <label for="codes">Spreading codes, up to {MAX_CHECK_USERS} users</label>
          <textarea
            id="codes"
            rows="5"
            spellcheck="false"
            autocomplete="off"
            bind:value={input.codes}
            oninput={() => (example = null)}></textarea>
          <select aria-label="Layout of the matrix" bind:value={input.layout}>
            <option value="rows">Each row is a code</option>
            <option value="columns">Each column is a code</option>
          </select>
          <p class="soft">Codes are scaled to energy 1. Chips 0 and 1 are read as +1 and −1.</p>
        </div>
        <div class="field">
          <label for="amplitudes">Received amplitudes, one per user, linear</label>
          <input
            id="amplitudes"
            type="text"
            autocomplete="off"
            bind:value={input.amplitudes}
            oninput={() => (example = null)}
          />
        </div>
        <div class="pair">
          <div class="field">
            <label for="user">User you counted</label>
            <input id="user" type="number" min="1" max={MAX_CHECK_USERS} bind:value={input.user} />
          </div>
          <div class="field">
            <label for="detector">Detector</label>
            <select id="detector" bind:value={input.detector}>
              <option value="mf">Matched filter</option>
              <option value="decorrelator">Decorrelator</option>
              <option value="mmse">MMSE</option>
            </select>
          </div>
        </div>
        <p class="soft">Eb/N0 is the one of the user you counted.</p>
      {/if}
    </section>

    <div class="results">
      {#if outcome.result === null}
        <section class="panel" aria-live="polite">
          <h2>{input.data.trim() ? 'The input needs a fix' : 'Nothing to check yet'}</h2>
          <p>{outcome.problem}</p>
        </section>
      {:else}
        {const result = $derived(outcome.result)}
        {const scenario = $derived(outcome.scenario)}
        {const offset = $derived(result.offset)}
        {const possible = $derived(result.causes.filter((c) => c.compatible))}
        {const excluded = $derived(result.causes.filter((c) => !c.compatible))}
        <section class="panel verdict {result.verdict}" aria-live="polite">
          <h2>{HEADLINES[result.verdict]}</h2>
          {#if result.verdict === 'incompatible'}
            <p>
              A correct simulation would give counts this far from theory with probability {chance(
                result.p,
              )}.
            </p>
          {:else if result.verdict === 'compatible'}
            <p>
              The counts agree with the exact curve, and an offset of 1 dB would have shown. This
              does not prove that the simulation is right.
            </p>
          {:else}
            <p>
              The counts agree with the exact curve, but they would also agree with a curve 1 dB
              away. Simulate more bits before you trust it.
            </p>
          {/if}
          {#if offset}
            {#if offset.fits}
              <OffsetRuler {offset} wrong={result.verdict === 'incompatible'} />
            {/if}
            <p>
              <strong>Offset from theory: {db(offset.db)} dB</strong>, 95% interval {db(offset.low)} to
              {db(offset.high)} dB.
              {#if !offset.fits}
                But no single offset fits all the points: the curve has a different shape.
              {:else if result.verdict === 'incompatible'}
                {offset.db > 0
                  ? 'The simulation needs more Eb/N0 than it should.'
                  : 'The simulation does better than the exact theory allows.'}
              {/if}
            </p>
          {:else}
            <p>These points do not say how many dB the curve is from theory.</p>
          {/if}

          {#if possible.length > 0}
            <h3>
              {result.verdict === 'incompatible'
                ? possible.length > 1
                  ? 'Known mistakes compatible with these counts'
                  : 'One known mistake is compatible with these counts'
                : 'These counts do not rule out a mistake'}
            </h3>
            <ul>
              {#each possible as cause (cause.id)}
                {const text = $derived(describeCause(cause.id, scenario))}
                <li>
                  <strong>{text.name}</strong>{#if cause.shiftDb !== null}, {db(cause.shiftDb)} dB{/if}.
                  {text.look}
                </li>
              {/each}
            </ul>
            {#if possible.length > 1}
              <p class="soft">These counts cannot tell them apart.</p>
            {/if}
          {:else if result.verdict === 'incompatible'}
            <h3>No known mistake explains these counts</h3>
            <p>
              It may be several mistakes at once, one that is not in this list, or a scenario
              different from the one chosen.
            </p>
          {/if}
          {#if excluded.length > 0}
            <p class="soft">
              Tested and not compatible: {excluded
                .map((c) => describeCause(c.id, scenario).name)
                .join('; ')}.
            </p>
          {/if}
          <div class="actions">
            <button onclick={onshare}>{copied ? 'Link copied' : 'Copy link to this check'}</button>
            <button onclick={() => save('ber-check.csv', 'text/csv', toCsv(result))}>
              Save CSV
            </button>
            <button
              onclick={() =>
                save('ber-check.json', 'application/json', toJson(result, input, scenario))}
            >
              Save JSON
            </button>
          </div>
        </section>

        <section class="panel">
          <h2>Your points and the theory</h2>
          <CheckChart
            {result}
            others={result.verdict === 'incompatible'
              ? possible.map((c) => ({ name: describeCause(c.id, scenario).name, curve: c.curve }))
              : []}
          />
          <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
          <div class="scroll" tabindex="0" role="region" aria-label="Values of every point">
            <table>
              <thead>
                <tr>
                  <th scope="col">Eb/N0</th>
                  <th scope="col" class="wide">Errors</th>
                  <th scope="col" class="wide">Bits</th>
                  <th scope="col">Measured</th>
                  <th scope="col">Theory</th>
                  <th scope="col" class="wide">p-value</th>
                  <th scope="col">Verdict</th>
                </tr>
              </thead>
              <tbody>
                {#each result.points as p, i (i)}
                  <tr>
                    <th scope="row">{String(p.ebN0Db).replace('-', '−')} dB</th>
                    <td class="wide">{formatCount(p.errors)}</td>
                    <td class="wide">{formatCount(p.bits)}</td>
                    <td>{formatBer(p.rate)}</td>
                    <td>{formatBer(p.expected)}</td>
                    <td class="wide">
                      {p.p >= 0.01 ? p.p.toFixed(2) : formatBer(Math.max(p.p, 1e-300))}
                    </td>
                    <td class={{ bad: p.verdict === 'incompatible' }}>
                      {POINT_VERDICTS[p.verdict]}
                    </td>
                  </tr>
                {/each}
              </tbody>
            </table>
          </div>
        </section>
      {/if}

      <Planner {...plan} onsave={save} />

      <section class="panel">
        <h2>What it assumes</h2>
        <p>
          White Gaussian noise, no coding, hard decisions at the exact thresholds, perfect
          synchronization. With fading, an independent gain for every symbol, known to the receiver.
          In CDMA the detector knows codes, amplitudes and noise level exactly, all users send BPSK
          at the same time, and there is no fading.
        </p>
        <p>
          The checker sees numbers, not code: it narrows the search, it does not find the mistake. <a
            href="https://github.com/LucaRovito60/sameband/blob/main/docs/THEORY.md#the-ber-checker"
          >
            Formulas and tests
          </a>
        </p>
        <details>
          <summary>How it decides</summary>
          <div class="how">
            <p>
              The number of errors is compared with a binomial distribution, exactly and not with a
              normal approximation. Two things are tested, each with half of the 1% risk: the worst
              single point, corrected for the number of points, and a small deviation on the same
              side everywhere. A correct simulation is called wrong at most once in 100 curves.
            </p>
            <p>
              You may stop each point after a chosen number of errors: the test stays valid. Do not
              keep simulating until the verdict is the one you want: that breaks it.
            </p>
            <p>
              In 16-QAM the bits of a symbol are not independent. Above −5 dB this makes the test
              more cautious. Below, false alarms can grow slightly: 26 in 3,000 correct curves
              between −10 and −8 dB, still about 1%.
            </p>
            <p>
              With fading, the bits of a symbol share its gain and often fail together. The counts
              are corrected for the exact extra variance: without this, up to 93 correct curves in
              3,000 were called wrong; with it, at most 13.
            </p>
          </div>
        </details>
      </section>
    </div>
  </div>
</main>

<style>
  .intro {
    display: grid;
    justify-items: start;
    gap: 0.6rem;
    padding-top: 1.1rem;
    padding-bottom: 1.4rem;
  }
  .intro button {
    margin-top: 0.4rem;
  }
  .columns {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    gap: 1.25rem;
    padding-top: 1.25rem;
    padding-bottom: 3rem;
  }
  h3 {
    font-size: 1.0625rem;
  }
  .results,
  .field {
    display: grid;
    grid-template-columns: minmax(0, 1fr);
    align-content: start;
  }
  .results {
    gap: 1.25rem;
  }
  .field {
    gap: 0.35rem;
  }
  .examples,
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
  }
  button[aria-pressed='true'] {
    border-color: var(--user1);
    box-shadow: inset 0 0 0 1px var(--user1);
  }
  textarea,
  input[type='text'],
  input[type='number'],
  select {
    width: 100%;
    min-width: 0;
  }
  textarea {
    padding: 0.5rem 0.75rem;
    resize: vertical;
    font-variant-numeric: tabular-nums;
    white-space: pre;
    overflow-x: auto;
  }
  .file {
    justify-self: start;
    position: relative;
    cursor: pointer;
  }
  .file:focus-within {
    outline: 3px solid var(--user1);
    outline-offset: 2px;
  }
  .pair {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.8rem;
  }
  .verdict {
    border-top: 6px solid var(--user1);
  }
  .verdict.weak {
    border-top-color: var(--control);
  }
  .verdict.incompatible {
    border-top-color: var(--danger);
  }
  .verdict h2 {
    font-size: clamp(1.625rem, 1.3rem + 1.4vw, 2.25rem);
  }
  .verdict.incompatible h2,
  .bad {
    color: var(--danger);
  }
  ul {
    display: grid;
    gap: 0.6rem;
    margin: 0;
    padding-left: 1.2rem;
  }
  li {
    max-width: 70ch;
  }
  .how {
    display: grid;
    gap: 0.8rem;
    margin-top: 0.75rem;
  }
  @media (max-width: 40rem) {
    .wide {
      display: none;
    }
  }
  @media (min-width: 60rem) {
    .columns {
      grid-template-columns: 24rem minmax(0, 1fr);
      align-items: start;
      gap: 2rem;
      padding-top: 1.75rem;
    }
    .form {
      position: sticky;
      top: 1rem;
      max-height: calc(100vh - 2rem);
      overflow-y: auto;
    }
  }
</style>
