<script lang="ts">
  import type { WidgetViewProps } from '../../api'
  import type { MqttButtonsConfig, MqttButtonsData } from './manifest'

  const {
    state: widget,
    config,
    invoke,
  }: WidgetViewProps<MqttButtonsConfig, MqttButtonsData> = $props()

  /** index -> 'busy' | 'ok' | 'err' (short feedback after a press). */
  let feedback = $state<Record<number, 'busy' | 'ok' | 'err'>>({})
  const connected = $derived(widget.data?.connected === true)
  const items = $derived(
    config.buttons.map((b, i) => ({
      label: b.label,
      status: widget.data?.buttons[i] ?? null,
    })),
  )

  async function press(index: number): Promise<void> {
    feedback = { ...feedback, [index]: 'busy' }
    let result: 'ok' | 'err' = 'ok'
    try {
      await invoke('press', { index })
    } catch {
      result = 'err'
    }
    feedback = { ...feedback, [index]: result }
    setTimeout(() => {
      if (feedback[index] === result) {
        feedback = Object.fromEntries(Object.entries(feedback).filter(([k]) => k !== String(index)))
      }
    }, 1500)
  }
</script>

{#if widget.data?.insecureAuth}
  <p class="hint" role="note">Passwort unverschlüsselt (mqtt://), besser mqtts://</p>
{/if}
<div class="mqtt-buttons">
  {#each items as item, i (i)}
    <button
      type="button"
      class="btn"
      class:ok={feedback[i] === 'ok'}
      class:err={feedback[i] === 'err'}
      disabled={!connected || feedback[i] === 'busy'}
      onclick={() => press(i)}
      aria-label={item.status?.on === true
        ? `${item.label} (an)`
        : item.status?.on === false
          ? `${item.label} (aus)`
          : item.label}
    >
      {#if item.status?.hasStatus}
        <span
          class="led"
          class:on={item.status.on === true}
          class:unknown={item.status.on === null}
          aria-hidden="true"
        ></span>
      {/if}
      <span class="label">{item.label}</span>
      {#if item.status?.hasStatus && item.status.on === null && item.status.value !== null}
        <span class="value">{item.status.value}</span>
      {/if}
    </button>
  {/each}
</div>

<style>
  .hint {
    margin: 0 0 var(--sc-space-2, 8px);
    font-size: var(--sc-fs-sm, 13px);
    color: var(--sc-text-muted, var(--sc-text));
  }
  .mqtt-buttons {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--sc-space-2, 8px);
    color: var(--sc-text);
  }
  .btn {
    display: flex;
    align-items: center;
    gap: var(--sc-space-2, 8px);
    min-height: 36px;
    padding: 4px var(--sc-space-3, 12px);
    border: 0;
    border-radius: var(--sc-radius-pill, 999px);
    background: var(--sc-surface-2, var(--sc-teal));
    color: var(--sc-text);
    font-family: var(--sc-font-label);
    text-transform: uppercase;
    letter-spacing: 0.06em;
    cursor: pointer;
    text-align: left;
  }
  .btn:hover:not(:disabled) {
    background: var(--sc-teal);
    color: var(--sc-on-teal, var(--sc-text));
  }
  .btn:disabled {
    opacity: 0.55;
    cursor: default;
  }
  .btn.ok {
    background: var(--sc-teal);
    color: var(--sc-on-teal, var(--sc-text));
  }
  .btn.err {
    background: var(--sc-error);
    color: var(--sc-on-error, var(--sc-text));
  }
  .btn:focus-visible {
    outline: 2px solid var(--sc-focus, var(--sc-text));
    outline-offset: 2px;
  }
  .led {
    flex: none;
    width: 10px;
    height: 10px;
    border-radius: 50%;
    background: var(--sc-text-muted, var(--sc-text));
    opacity: 0.5;
  }
  .led.on {
    background: var(--sc-teal);
    opacity: 1;
  }
  .led.unknown {
    opacity: 0.25;
  }
  .label {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .value {
    margin-left: auto;
    font-family: var(--sc-font-body, inherit);
    text-transform: none;
    color: var(--sc-text-muted, var(--sc-text));
  }
</style>
