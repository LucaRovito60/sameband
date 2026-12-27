<script lang="ts">
  /** `scene`: the id of the section that the link opens and starts. */
  let { scene, detail = '' }: { scene: string; detail?: string } = $props();
  let copied = $state(false);

  async function copy() {
    await navigator.clipboard.writeText(
      `${location.origin}${location.pathname}#gps=${scene}${detail}`,
    );
    copied = true;
    setTimeout(() => (copied = false), 2000);
  }
</script>

<button onclick={copy}>{copied ? 'Link copied' : 'Copy link to this result'}</button>
