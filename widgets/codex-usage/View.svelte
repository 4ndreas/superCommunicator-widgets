<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import UsageRows from '../_shared/usage/UsageRows.svelte'
  import { whenText } from '../_shared/usage/manifest'
  import type { CodexUsageConfig, CodexUsageData } from './manifest'

  const { state: widget }: WidgetViewProps<CodexUsageConfig, CodexUsageData> = $props()

  const windows = $derived(widget.data?.windows ?? [])
  /** Stale: show whether the session file or only the limit event is old. */
  const diagnosis = $derived.by(() => {
    if (widget.status !== 'stale' || !widget.data) return null
    const now = Date.now()
    const file = whenText(widget.data.lastActivityAt, now)
    const event = whenText(widget.data.capturedAt, now)
    return [
      file ? `letzte Session-Aktivität: ${file}` : null,
      event ? `letztes Limit-Event: ${event}` : null,
    ]
      .filter(Boolean)
      .join(' · ')
  })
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
  {#if diagnosis}
    <p class="source diag">{diagnosis}</p>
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
