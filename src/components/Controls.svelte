<script lang="ts">
  import type { CodeFamily } from '../core/link';
  import { MAX_USERS } from '../core/link';
  import { formatDb } from '../lib/format';
  import type { Lab } from '../lib/lab.svelte';
  import type { Control } from '../scenes/scenes';
  import {
    AMPLITUDE_RANGE,
    CODE_LENGTHS,
    DEFAULT_STATE,
    EBN0_RANGE,
    JAMMER_RANGE,
    MAX_SEED,
  } from '../lib/state';

  interface Props {
    lab: Lab;
    only?: readonly Control[];
  }
  let { lab, only = ['users', 'ebN0', 'codes', 'power', 'seed'] }: Props = $props();

  const FAMILIES: { id: CodeFamily; name: string; hint: string }[] = [
    {
      id: 'walsh',
      name: 'Walsh',
      hint: 'Orthogonal: no interference while users are synchronous.',
    },
    { id: 'gold', name: 'Gold', hint: 'Length 31, small and bounded correlations.' },
    { id: 'random', name: 'Random', hint: 'Coin-flip chips: correlations come as they come.' },
  ];

  const nUsers = $derived(lab.state.amplitudesDb.length);
  const lengths = $derived(CODE_LENGTHS[lab.state.family]);
  const hint = $derived(FAMILIES.find((f) => f.id === lab.state.family)!.hint);
  const equal = $derived(lab.state.amplitudesDb.every((a) => a === 0));

  function setUsers(count: number) {
    const current = lab.state.amplitudesDb;
    lab.update({
      amplitudesDb: Array.from({ length: count }, (_, k) => current[k] ?? 0),
    });
  }

  function setAmplitude(k: number, db: number) {
    lab.update({ amplitudesDb: lab.state.amplitudesDb.map((a, j) => (j === k ? db : a)) });
  }
</script>

<div class="controls">
  {#if only.includes('users')}
    <div class="field">
      <label for="users">Users on the band <output>{nUsers}</output></label>
      <input
        id="users"
        type="range"
        min="1"
        max={MAX_USERS}
        value={nUsers}
        oninput={(e) => setUsers(e.currentTarget.valueAsNumber)}
      />
    </div>
  {/if}
  {#if only.includes('ebN0')}
    <div class="field">
      <label for="ebn0">Eb/N0 of user 1 <output>{lab.state.ebN0Db} dB</output></label>
      <input
        id="ebn0"
        type="range"
        {...EBN0_RANGE}
        value={lab.state.ebN0Db}
        oninput={(e) => lab.update({ ebN0Db: e.currentTarget.valueAsNumber })}
      />
    </div>
  {/if}
  {#if only.includes('jammer') && lab.state.jammerDb !== undefined}
    <div class="field">
      <label for="jammer">
        Jammer power, relative to user 1 <output>{formatDb(lab.state.jammerDb)}</output>
      </label>
      <input
        id="jammer"
        type="range"
        {...JAMMER_RANGE}
        value={lab.state.jammerDb}
        aria-valuetext={formatDb(lab.state.jammerDb)}
        oninput={(e) => lab.update({ jammerDb: e.currentTarget.valueAsNumber })}
      />
    </div>
    <div class="field">
      <label for="jammer-frequency">
        Jammer frequency <output>{lab.state.jammerFrequency}/T</output>
      </label>
      <input
        id="jammer-frequency"
        type="range"
        min="0"
        max={Math.floor(lab.state.nChips / 2)}
        value={lab.state.jammerFrequency}
        oninput={(e) => lab.update({ jammerFrequency: e.currentTarget.valueAsNumber })}
      />
    </div>
  {/if}
  {#if only.includes('delay') && lab.state.delayChips !== undefined}
    <div class="field">
      <label for="delay">
        Delay of user 2
        <output>{lab.state.delayChips} {lab.state.delayChips === 1 ? 'chip' : 'chips'}</output>
      </label>
      <input
        id="delay"
        type="range"
        min="0"
        max={lab.state.nChips - 1}
        value={lab.state.delayChips}
        oninput={(e) => lab.update({ delayChips: e.currentTarget.valueAsNumber })}
      />
    </div>
  {/if}
  {#if only.includes('codes')}
    <fieldset>
      <legend>Spreading codes</legend>
      <div class="choices">
        {#each FAMILIES as f (f.id)}
          <label class="choice">
            <input
              type="radio"
              name="family"
              value={f.id}
              checked={lab.state.family === f.id}
              onchange={() => lab.update({ family: f.id })}
            />
            {f.name}
          </label>
        {/each}
      </div>
      <p class="soft hint">{hint}</p>
      <div class="row">
        <label for="length">Chips per bit</label>
        <select
          id="length"
          value={lab.state.nChips}
          disabled={lengths.length === 1}
          onchange={(e) => lab.update({ nChips: Number(e.currentTarget.value) })}
        >
          {#each lengths as n (n)}
            <option value={n} disabled={lab.state.family === 'walsh' && n < nUsers}>{n}</option>
          {/each}
        </select>
      </div>
    </fieldset>
  {/if}
  {#if only.includes('power')}
    <fieldset>
      <legend>Received power, relative to user 1</legend>
      {#if nUsers === 1}
        <p class="soft hint">User 1 is alone. Add users to set their power.</p>
      {/if}
      {#each lab.state.amplitudesDb as db, k (k)}
        {#if k > 0}
          <div class="power">
            <label for="power-{k}">User {k + 1}</label>
            <input
              id="power-{k}"
              type="range"
              {...AMPLITUDE_RANGE}
              value={db}
              aria-valuetext={formatDb(db)}
              oninput={(e) => setAmplitude(k, e.currentTarget.valueAsNumber)}
            />
            <output for="power-{k}">{formatDb(db)}</output>
          </div>
        {/if}
      {/each}
      {#if nUsers > 1}
        <button
          disabled={equal}
          onclick={() => lab.update({ amplitudesDb: lab.state.amplitudesDb.map(() => 0) })}
        >
          Set equal power
        </button>
      {/if}
    </fieldset>
  {/if}
  {#if only.includes('seed')}
    <div class="row">
      <label for="seed">Seed</label>
      <input
        id="seed"
        type="number"
        min="0"
        max={MAX_SEED}
        value={lab.state.seed}
        onchange={(e) => {
          const seed = e.currentTarget.valueAsNumber;
          if (Number.isFinite(seed)) lab.update({ seed });
          e.currentTarget.value = String(lab.state.seed);
        }}
      />
      <button onclick={() => lab.update({ seed: (lab.state.seed + 1) % (MAX_SEED + 1) })}>
        Next seed
      </button>
    </div>
    <p class="soft hint">The seed fixes the random codes, the bits and the noise.</p>
    <button onclick={() => lab.update(DEFAULT_STATE)}>Reset to the near-far case</button>
  {/if}
</div>

<style>
  .controls {
    display: grid;
    gap: 1.25rem;
  }
  .field label {
    display: flex;
    justify-content: space-between;
  }
  output {
    font-weight: 650;
  }
  fieldset {
    margin: 0;
    padding: 0;
    border: 0;
    min-width: 0;
  }
  legend {
    padding: 0;
    margin-bottom: 0.35rem;
  }
  .choices {
    display: flex;
    flex-wrap: wrap;
    gap: 0 1.1rem;
  }
  .choice {
    display: flex;
    align-items: center;
    gap: 0.4rem;
    min-height: 2.5rem;
  }
  .choice input {
    width: 1.15rem;
    height: 1.15rem;
    margin: 0;
    accent-color: var(--ink);
  }
  .hint {
    font-size: 0.9375rem;
  }
  .row {
    display: flex;
    align-items: center;
    gap: 0.6rem;
  }
  fieldset .row {
    margin-top: 0.6rem;
  }
  input[type='number'] {
    width: 6.5rem;
    min-width: 0;
  }
  .power {
    display: grid;
    grid-template-columns: 4.2rem 1fr 4rem;
    align-items: center;
    gap: 0.5rem;
  }
  .power output {
    text-align: right;
    font-weight: 400;
  }
  fieldset button {
    margin-top: 0.4rem;
  }
</style>
