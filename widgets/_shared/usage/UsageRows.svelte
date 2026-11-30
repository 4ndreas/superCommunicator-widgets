<script lang="ts">
  /**
   * Shared View part of the usage widgets: one row per window with label,
   * bar, percentage, elapsed ring, "Reset in" and "um". Recomputes every
   * minute from the raw values (no provider round trip).
   */
  import { msUntilNextMinute, usageRow, type UsageWindow } from './manifest'

  interface Props {
    windows: UsageWindow[]
  }
  const { windows }: Props = $props()

  let now = $state(Date.now())

  $effect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = (): void => {
      now = Date.now()
      timer = setTimeout(tick, msUntilNextMinute(now))
    }
    timer = setTimeout(tick, msUntilNextMinute(Date.now()))
    return () => {
      clearTimeout(timer)
    }
  })

  const rows = $derived(windows.map((w) => usageRow(w, now)))

  // Ring: r = 7, circumference 2 * pi * 7.
  const CIRC = 43.98
</script>

<ul class="usage-rows">
  {#each rows as row (row.key)}
    <li class="row" data-level={row.level} class:expired={row.expired}>
      <div class="top">
        <span class="label">{row.label}</span>
        <span
          class="bar"
          role="meter"
          aria-label="{row.label} genutzt"
          aria-valuemin="0"
          aria-valuemax="100"
          aria-valuenow={row.percent ?? 0}
        >
          <span class="fill" style:width="{row.barPercent}%"></span>
        </span>
        <span class="pct">{row.percent === null ? '?' : `${String(row.percent)} %`}</span>
      </div>
      <div class="bottom">
        {#if row.elapsed !== null}
          <svg
            class="ring"
            viewBox="0 0 18 18"
            width="14"
            height="14"
            role="img"
            aria-label="{Math.round(row.elapsed * 100)} % des Fensters vergangen"
          >
            <circle class="track" cx="9" cy="9" r="7" />
            <circle
              class="done"
              cx="9"
              cy="9"
              r="7"
              stroke-dasharray="{row.elapsed * CIRC} {CIRC}"
              transform="rotate(-90 9 9)"
            />
          </svg>
          <span class="muted">{Math.round(row.elapsed * 100)} % vergangen</span>
        {/if}
        {#if row.expired}
          <span class="muted">Fenster neu begonnen, Stand veraltet</span>
        {:else if row.resetsIn}
          <span class="reset">Reset in <strong>{row.resetsIn}</strong></span>
          <span class="muted">um {row.resetsAt}</span>
        {/if}
      </div>
    </li>
  {/each}
</ul>

<style>
  .usage-rows {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: var(--sc-space-3, 12px);
    color: var(--sc-text);
  }
  .top {
    display: grid;
    grid-template-columns: 84px minmax(0, 1fr) 48px;
    align-items: center;
    gap: var(--sc-space-2, 8px);
  }
  .label {
    font-family: var(--sc-font-label);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }
  .bar {
    position: relative;
    height: 10px;
    border-radius: var(--sc-radius-pill, 999px);
    background: var(--sc-surface-2, var(--sc-line));
    overflow: hidden;
  }
  .fill {
    position: absolute;
    inset: 0 auto 0 0;
    border-radius: inherit;
    background: var(--sc-olive);
  }
  .row[data-level='high'] .fill {
    background: var(--sc-mustard);
  }
  .row[data-level='critical'] .fill {
    background: var(--sc-error);
  }
  .pct {
    text-align: right;
    font-family: var(--sc-font-label);
    font-variant-numeric: tabular-nums;
  }
  .bottom {
    display: flex;
    align-items: center;
    gap: var(--sc-space-2, 8px);
    margin-top: 4px;
    padding-left: calc(84px + var(--sc-space-2, 8px));
    font-size: var(--sc-fs-sm, 13px);
    font-variant-numeric: tabular-nums;
  }
  .ring {
    flex: none;
  }
  .ring circle {
    fill: none;
    stroke-width: 3;
  }
  .ring .track {
    stroke: var(--sc-surface-2, var(--sc-line));
  }
  .ring .done {
    stroke: var(--sc-teal);
  }
  .reset strong {
    font-weight: 600;
  }
  .muted {
    color: var(--sc-text-muted, var(--sc-text));
  }
  .expired .pct,
  .expired .label {
    color: var(--sc-text-muted, var(--sc-text));
  }
</style>
