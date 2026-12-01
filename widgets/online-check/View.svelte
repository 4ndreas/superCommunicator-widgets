<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import type { OnlineCheckConfig, OnlineCheckData } from './manifest'

  // Refresh lives in the card header (manifest.manualRefresh).
  const { state: widget }: WidgetViewProps<OnlineCheckConfig, OnlineCheckData> = $props()

  const results = $derived(widget.data?.results ?? [])

  function detail(r: OnlineCheckData['results'][number]): string {
    if (!r.online) return r.error ?? 'offline'
    const parts: string[] = []
    if (r.latencyMs !== null) parts.push(`${String(r.latencyMs)} ms`)
    if (r.httpStatus !== null) parts.push(`HTTP ${String(r.httpStatus)}`)
    return parts.join(' · ')
  }
</script>

<div class="online-check">
  {#if results.length === 0 && widget.status === 'ok'}
    <p class="empty">Noch keine Ziele eingetragen.</p>
  {:else if results.length > 0}
    <ul class="rows">
      {#each results as r, i (i)}
        <li class="row">
          <span
            class="led"
            class:on={r.online}
            role="img"
            aria-label={r.online ? 'online' : 'offline'}
          ></span>
          <span class="name">{r.name}</span>
          <span class="detail" class:err={!r.online} title={detail(r)}>{detail(r)}</span>
        </li>
      {/each}
    </ul>
  {/if}
</div>

<style>
  .online-check {
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-1, 4px);
    color: var(--sc-text);
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }
  .row {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--sc-space-2, 8px);
    min-height: 22px;
    line-height: 1.25;
  }
  .led {
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--sc-error);
  }
  .led.on {
    background: var(--sc-teal);
  }
  .name {
    font-family: var(--sc-font-label);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .detail {
    overflow: hidden;
    font-size: var(--sc-fs-sm, 13px);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--sc-text-muted, var(--sc-text));
  }
  .empty {
    margin: 0;
    font-size: var(--sc-fs-sm, 13px);
    color: var(--sc-text-muted, var(--sc-text));
  }
  .detail.err {
    color: var(--sc-error-text, var(--sc-error));
  }
</style>
