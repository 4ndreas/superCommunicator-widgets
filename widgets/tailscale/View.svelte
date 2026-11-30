<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import {
    formatAgo,
    type TailscaleConfig,
    type TailscaleData,
    type TailscalePeer,
  } from './manifest'

  const { state: widget, invoke }: WidgetViewProps<TailscaleConfig, TailscaleData> = $props()

  let busy = $state(false)
  const data = $derived(widget.data)
  const now = $derived(widget.updatedAt ? Date.parse(widget.updatedAt) : Date.now())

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

  function detail(p: TailscalePeer): string {
    if (p.online) return p.ips[0] ?? ''
    const ago = formatAgo(p.lastSeen, now)
    return ago ? `zuletzt ${ago}` : 'offline'
  }
</script>

<div class="tailscale">
  {#if data}
    <ul class="rows">
      {#if data.self}
        <li class="row self">
          <span class="led" class:on={data.self.online} role="img" aria-label="dieses Gerät"></span>
          <span class="name">{data.self.hostName}</span>
          <span class="detail">dieses Gerät · {data.self.ips[0] ?? ''}</span>
        </li>
      {/if}
      {#each data.peers as p (p.dnsName || p.hostName)}
        <li class="row">
          <span
            class="led"
            class:on={p.online}
            role="img"
            aria-label={p.online ? 'online' : 'offline'}
          ></span>
          <span class="name" title={p.dnsName}>{p.hostName}</span>
          <span class="detail" class:off={!p.online}>{detail(p)}</span>
        </li>
      {/each}
    </ul>
    {#if data.missing.length > 0}
      <p class="missing">Nicht im Tailnet: {data.missing.join(', ')}</p>
    {/if}
  {/if}
  <button type="button" class="refresh" onclick={refresh} disabled={busy}>
    {busy ? 'Lädt …' : 'Aktualisieren'}
  </button>
</div>

<style>
  .tailscale {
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
  .self .name {
    color: var(--sc-text-muted, var(--sc-text));
  }
  .detail {
    font-variant-numeric: tabular-nums;
    color: var(--sc-text-muted, var(--sc-text));
  }
  .detail.off {
    color: var(--sc-error-text, var(--sc-error));
  }
  .missing {
    margin: 0;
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
