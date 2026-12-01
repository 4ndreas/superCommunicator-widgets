<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import { formatClock, msUntilNextTick, zoneDiffLabel, type ClockConfig } from './manifest'

  const { config }: WidgetViewProps<ClockConfig, null> = $props()

  let now = $state(new Date())

  $effect(() => {
    const showSeconds = config.showSeconds
    let timer: ReturnType<typeof setTimeout> | undefined
    const tick = (): void => {
      now = new Date()
      timer = setTimeout(tick, msUntilNextTick(now, showSeconds))
    }
    timer = setTimeout(tick, msUntilNextTick(new Date(), showSeconds))
    return () => {
      clearTimeout(timer)
    }
  })

  const main = $derived(formatClock(now))
  const second = $derived(config.secondZone ? formatClock(now, config.secondZone) : null)
  const secondDiff = $derived(config.secondZone ? zoneDiffLabel(now, config.secondZone) : '')
  const iso = $derived(now.toISOString())
</script>

<div class="clock-widget">
  <time class="clock" datetime={iso}>
    <span class="hm">{main.hm}</span>{#if config.showSeconds}<span class="sec">
        {main.seconds}
      </span>{/if}
  </time>
  {#if config.showDate || second}
    <div class="side">
      {#if config.showDate}
        <p class="date">{main.date}</p>
      {/if}
      {#if second}
        <p class="second">
          <span class="zone">{config.secondZoneName || config.secondZone}</span>
          <span class="zone-time">{second.hm}</span>
          <span class="diff">{secondDiff}</span>
        </p>
      {/if}
    </div>
  {/if}
</div>

<style>
  /* Time left, date and second zone stacked beside it: one block high. */
  .clock-widget {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--sc-space-1, 4px) var(--sc-space-4, 16px);
    color: var(--sc-text);
  }
  .side {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
  }
  .clock {
    font-family: var(--sc-font-label);
    font-size: var(--sc-fs-clock, 56px);
    line-height: 1;
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.02em;
  }
  .sec {
    font-size: 0.45em;
    margin-left: 0.15em;
    color: var(--sc-teal);
  }
  .date {
    margin: 0;
    color: var(--sc-text-muted, var(--sc-text));
  }
  .second {
    margin: 0;
    display: flex;
    gap: var(--sc-space-2, 8px);
    align-items: baseline;
  }
  .zone {
    font-family: var(--sc-font-label);
    text-transform: uppercase;
    letter-spacing: 0.06em;
  }
  .zone-time {
    font-family: var(--sc-font-label);
    font-size: var(--sc-fs-lg, 20px);
    font-variant-numeric: tabular-nums;
  }
  .diff {
    color: var(--sc-text-muted, var(--sc-text));
  }
</style>
