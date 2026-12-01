<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import UsageRows from '../_shared/usage/UsageRows.svelte'
  import type { CodexUsageConfig, CodexUsageData } from './manifest'

  // Plan ("plus") and diagnosis come from the manifest (subtitle, diagnostics)
  // and appear in the card header; refresh too (manualRefresh).
  const { state: widget }: WidgetViewProps<CodexUsageConfig, CodexUsageData> = $props()

  const windows = $derived(widget.data?.windows ?? [])
</script>

<div class="codex-usage">
  {#if windows.length > 0}
    <UsageRows {windows} />
  {:else if widget.data}
    <p class="empty">Keine Limits in den Codex-Daten.</p>
  {/if}
</div>

<style>
  .codex-usage {
    color: var(--sc-text);
  }
  .empty {
    margin: 0;
    font-size: var(--sc-fs-sm, 13px);
    color: var(--sc-text-muted, var(--sc-text));
  }
</style>
