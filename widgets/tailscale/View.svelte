<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import {
    formatAgo,
    type TailscaleConfig,
    type TailscaleData,
    type TailscalePeer,
  } from './manifest'

  // Refresh lives in the card header (manifest.manualRefresh).
  const { state: widget }: WidgetViewProps<TailscaleConfig, TailscaleData> = $props()

  const data = $derived(widget.data)
  const now = $derived(widget.updatedAt ? Date.parse(widget.updatedAt) : Date.now())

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
          <span class="detail" title={data.self.ips.join(', ')}>
            dieses Gerät · {data.self.ips[0] ?? ''}
          </span>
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
          <span class="detail" class:off={!p.online} title={p.ips.join(', ')}>{detail(p)}</span>
        </li>
      {/each}
    </ul>
    {#if data.missing.length > 0}
      <p class="missing">Nicht im Tailnet: {data.missing.join(', ')}</p>
    {/if}
  {/if}
</div>

<style>
  .tailscale {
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
  .self .name {
    color: var(--sc-text-muted, var(--sc-text));
  }
  .detail {
    overflow: hidden;
    font-size: var(--sc-fs-sm, 13px);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    text-overflow: ellipsis;
    color: var(--sc-text-muted, var(--sc-text));
  }
  .detail.off {
    color: var(--sc-error-text, var(--sc-error));
  }
  .missing {
    margin: 0;
    color: var(--sc-error-text, var(--sc-error));
  }
</style>
