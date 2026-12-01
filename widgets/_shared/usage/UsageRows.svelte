<script lang="ts">
  /**
   * Shared View part of the usage widgets: ONE line per window with label,
   * bar (elapsed share as a thin mark), percentage and reset countdown; the
   * reset time and details are in the tooltip. Recomputes every minute from
   * the raw values (no provider round trip).
   */
  import { msUntilNextMinute, usageRow, type UsageRow, type UsageWindow } from './manifest'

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

  function pctText(row: UsageRow): string {
    return row.percent === null ? '' : `${String(row.percent)} %`
  }

  /** Right column: countdown, or a short state text instead (muted row). */
  function resetText(row: UsageRow): string {
    if (row.expired) return 'neu'
    if (row.percent === null) return 'keine Daten'
    return row.resetsIn ?? ''
  }

  /** Details that do not fit into the single row. */
  function tooltip(row: UsageRow): string {
    const lines = [
      `${row.label}: ${row.percent === null ? 'unbekannt' : `${String(row.percent)} % genutzt`}`,
    ]
    if (row.expired) lines.push('Fenster neu begonnen, Stand veraltet')
    if (row.resetsIn && row.resetsAt) lines.push(`Reset in ${row.resetsIn}, um ${row.resetsAt}`)
    if (row.elapsed !== null && !row.expired) {
      lines.push(
        `${String(Math.round(row.elapsed * 100))} % des Fensters vergangen (Strich im Balken)`,
      )
    }
    return lines.join('\n')
  }
</script>

<ul class="usage-rows">
  {#each rows as row (row.key)}
    {@const text = tooltip(row)}
    <li
      class="row"
      data-level={row.level}
      class:dim={row.expired || row.percent === null}
      title={text}
    >
      <span class="label">{row.label}</span>
      <span
        class="track"
        role="meter"
        aria-label="{row.label} genutzt"
        aria-valuemin="0"
        aria-valuemax="100"
        aria-valuenow={row.percent ?? 0}
        aria-valuetext={text.replaceAll('\n', ', ')}
      >
        <span class="bar"><span class="fill" style:width="{row.barPercent}%"></span></span>
        {#if row.elapsed !== null && !row.expired}
          <span class="elapsed" style:left="{row.elapsed * 100}%"></span>
        {/if}
      </span>
      <span class="pct">{pctText(row)}</span>
      <span class="reset">{resetText(row)}</span>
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
    gap: var(--sc-space-1, 4px);
    color: var(--sc-text);
  }
  /* One line per window: label, bar with elapsed mark, percent, countdown. */
  .row {
    display: grid;
    grid-template-columns: 72px minmax(0, 1fr) 44px 68px;
    align-items: center;
    gap: var(--sc-space-2, 8px);
    min-height: 22px;
    white-space: nowrap;
  }
  .label {
    overflow: hidden;
    font-family: var(--sc-font-label);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    text-overflow: ellipsis;
  }
  .track {
    position: relative;
    display: block;
    height: 14px;
  }
  .bar {
    position: absolute;
    inset: 3px 0;
    overflow: hidden;
    border-radius: var(--sc-radius-pill, 999px);
    background: var(--sc-surface-2, var(--sc-line));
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
  /* Elapsed share of the window: thin mark across the bar. */
  .elapsed {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    margin-left: -1px;
    border-radius: 1px;
    background: var(--sc-text);
  }
  .pct {
    text-align: right;
    font-family: var(--sc-font-label);
    font-variant-numeric: tabular-nums;
  }
  .reset {
    overflow: hidden;
    font-size: var(--sc-fs-sm, 13px);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    color: var(--sc-text-muted, var(--sc-text));
  }
  .dim .label,
  .dim .pct {
    color: var(--sc-text-muted, var(--sc-text));
  }
</style>
