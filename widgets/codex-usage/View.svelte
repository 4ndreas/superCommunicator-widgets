<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import UsageRows from '../_shared/usage/UsageRows.svelte'
  import type { CodexUsageConfig, CodexUsageData } from './manifest'

  const { state: widget }: WidgetViewProps<CodexUsageConfig, CodexUsageData> = $props()

  const windows = $derived(widget.data?.windows ?? [])
</script>

<div class="codex-usage">
  {#if windows.length > 0}
    <UsageRows {windows} />
  {:else}
    <p class="empty">Keine Limits in den Codex-Daten.</p>
  {/if}
  {#if widget.data?.source}
    <p class="source">{widget.data.source}</p>
  {/if}
</div>

<style>
  .codex-usage {
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-2, 8px);
    color: var(--sc-text);
  }
  .source,
  .empty {
    margin: 0;
    font-size: var(--sc-fs-sm, 13px);
    color: var(--sc-text-muted, var(--sc-text));
  }
</style>
