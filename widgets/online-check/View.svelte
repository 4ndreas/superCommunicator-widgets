<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import type { OnlineCheckConfig, OnlineCheckData } from './manifest'

  const { state: widget, invoke }: WidgetViewProps<OnlineCheckConfig, OnlineCheckData> = $props()

  let busy = $state(false)
  const results = $derived(widget.data?.results ?? [])

  async function refresh(): Promise<void> {
    busy = true
    try {
      await invoke('refresh')
    } catch {
      /* the frame shows errors via state */
    } finally {
      busy = false
    }
  }

  function detail(r: OnlineCheckData['results'][number]): string {
    if (!r.online) return r.error ?? 'offline'
    const parts: string[] = []
    if (r.latencyMs !== null) parts.push(`${String(r.latencyMs)} ms`)
    if (r.httpStatus !== null) parts.push(`HTTP ${String(r.httpStatus)}`)
    return parts.join(' · ')
  }
</script>

<div class="online-check">
  {#if results.length > 0}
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
          <span class="detail" class:err={!r.online}>{detail(r)}</span>
        </li>
      {/each}
    </ul>
  {/if}
  <button type="button" class="refresh" onclick={refresh} disabled={busy}>
    {busy ? 'Prüft …' : 'Aktualisieren'}
  </button>
</div>

<style>
  .online-check {
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-2, 8px);
    color: var(--sc-text);
  }
  .rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-1, 4px);
  }
  .row {
    display: grid;
    grid-template-columns: auto 1fr auto;
    align-items: center;
    gap: var(--sc-space-2, 8px);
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
    font-variant-numeric: tabular-nums;
    color: var(--sc-text-muted, var(--sc-text));
  }
  .detail.err {
    color: var(--sc-error-text, var(--sc-error));
  }
  .refresh {
    align-self: flex-end;
    font-family: var(--sc-font-label);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    border: 0;
    border-radius: var(--sc-radius-pill, 999px);
    padding: 2px var(--sc-space-3, 12px);
    background: var(--sc-teal);
    color: var(--sc-on-teal, var(--sc-text));
    cursor: pointer;
  }
  .refresh:disabled {
    opacity: 0.6;
    cursor: default;
  }
  .refresh:focus-visible {
    outline: 2px solid var(--sc-focus, var(--sc-text));
    outline-offset: 2px;
  }
</style>
