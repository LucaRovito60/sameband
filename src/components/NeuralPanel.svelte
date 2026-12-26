<script lang="ts">
  import { TRAINING } from '../core/nn/trainer';
  import { ML_MAX_USERS } from '../core/detectors';
  import { formatCount } from '../lib/format';
  import type { Lab } from '../lib/lab.svelte';
  import { readColors } from '../lib/theme.svelte';
  import { LOSS_EVERY } from '../workers/protocol';
  import Canvas from './Canvas.svelte';

  let { lab }: { lab: Lab } = $props();

  const neural = $derived(lab.neural);
  const examples = $derived(formatCount(neural.step * TRAINING.batchSize));
  const lastLoss = $derived(neural.losses.at(-1));

  const LEFT = 50;
  const BOTTOM = 26;
  const TOP = 10;
  const DECADES = [1, 0.1, 0.01, 0.001];

  function draw(ctx: CanvasRenderingContext2D, width: number, height: number) {
    const c = readColors(['--line', '--ink-soft', '--nn']);
    const plotBottom = height - BOTTOM;
    const x = (step: number) => LEFT + (step / neural.totalSteps) * (width - LEFT - 8);
    const y = (loss: number) => TOP + (-Math.log10(loss) / 3) * (plotBottom - TOP);

    ctx.strokeStyle = c['--line'];
    ctx.fillStyle = c['--ink-soft'];
    ctx.lineWidth = 1;
    ctx.textAlign = 'right';
    ctx.textBaseline = 'middle';
    for (const loss of DECADES) {
      ctx.beginPath();
      ctx.moveTo(LEFT, y(loss));
      ctx.lineTo(width - 8, y(loss));
      ctx.stroke();
      ctx.fillText(String(loss), LEFT - 8, y(loss));
    }
    ctx.textAlign = 'left';
    ctx.fillText('Training step 0', LEFT, height - 8);
    ctx.textAlign = 'right';
    ctx.fillText(formatCount(neural.totalSteps), width - 8, height - 8);
    ctx.textAlign = 'left';

    ctx.strokeStyle = c['--nn'];
    ctx.lineWidth = 2;
    ctx.lineJoin = 'round';
    ctx.beginPath();
    neural.losses.forEach((loss, i) => {
      ctx.lineTo(x((i + 1) * LOSS_EVERY), y(Math.min(1, Math.max(loss, 0.001))));
    });
    ctx.stroke();
  }
</script>

<p>
  A small network reads the matched-filter outputs of all users and learns to correct them from
  simulated bits whose value is known. Nobody tells it the codes or the powers.
</p>

<div class="buttons">
  {#if neural.status === 'training'}
    <button onclick={() => neural.pause()}>Stop training</button>
  {:else if neural.status === 'paused'}
    <button class="primary" onclick={() => neural.resume()}>Continue training</button>
  {:else if neural.status === 'untrained' || neural.status === 'failed'}
    <button class="primary" onclick={() => neural.train(lab.linkConfig)}>Train the network</button>
  {/if}
  {#if neural.status === 'paused' || neural.status === 'trained'}
    <button
      onclick={() => {
        neural.reset();
        neural.outdated = false;
      }}
    >
      Forget everything
    </button>
  {/if}
  <span role="status">
    {#if neural.status === 'failed'}
      <span class="danger">Training stopped: {neural.error}</span>
    {:else if neural.status === 'trained'}
      Trained on {examples} bits per user
    {:else if neural.status === 'paused'}
      Stopped after {examples} bits per user
    {:else if neural.status === 'training'}
      Training
    {:else if neural.outdated}
      The link changed, so the old network no longer applies. Train it again.
    {/if}
  </span>
</div>

{#if neural.step > 0}
  <h3>Training loss (cross-entropy)</h3>
  <Canvas
    height={190}
    {draw}
    label="Training loss after {neural.step} of {neural.totalSteps} steps: {lastLoss?.toFixed(4)}."
  />
{/if}

<ul class="soft">
  <li>
    It learns these codes and these powers only. Change them and it must be trained again; the other
    detectors just recompute a formula.
  </li>
  <li>
    It learns from Eb/N0 between {TRAINING.ebN0DbRange[0]} and {TRAINING.ebN0DbRange[1]} dB. Outside that
    range it is guessing.
  </li>
  <li>
    No detector beats the optimum. At best the network gets close to it, without the 2<sup>K</sup>
    search that limits the optimal detector to {ML_MAX_USERS} users here.
  </li>
</ul>

<style>
  .buttons {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.6rem 1rem;
  }
  h3 {
    font-size: 1rem;
  }
  ul {
    display: grid;
    gap: 0.35rem;
    max-width: 70ch;
    margin: 0;
    padding-left: 1.1rem;
  }
  .danger {
    color: var(--danger);
  }
</style>
