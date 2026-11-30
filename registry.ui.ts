/**
 * UI registry: one entry per widget type (manifest plus View component).
 * Imported by the app UI and bundled into the renderer build. Must not import
 * providers or anything that needs Node.
 */
import type { Component } from 'svelte'
import type { WidgetManifest, WidgetViewProps } from './api'
import { manifest as claudeUsage } from './widgets/claude-usage/manifest'
import ClaudeUsageView from './widgets/claude-usage/View.svelte'
import { manifest as clock } from './widgets/clock/manifest'
import ClockView from './widgets/clock/View.svelte'
import { manifest as codexUsage } from './widgets/codex-usage/manifest'
import CodexUsageView from './widgets/codex-usage/View.svelte'
import { manifest as mqttButtons } from './widgets/mqtt-buttons/manifest'
import MqttButtonsView from './widgets/mqtt-buttons/View.svelte'
import { manifest as onlineCheck } from './widgets/online-check/manifest'
import OnlineCheckView from './widgets/online-check/View.svelte'
import { manifest as tailscale } from './widgets/tailscale/manifest'
import TailscaleView from './widgets/tailscale/View.svelte'

export interface UiRegistryEntry {
  manifest: WidgetManifest<unknown>
  // never: each View narrows Config and Data; props are contravariant.
  View: Component<WidgetViewProps<never, never>>
}

export const uiRegistry: readonly UiRegistryEntry[] = [
  { manifest: clock, View: ClockView },
  { manifest: onlineCheck, View: OnlineCheckView },
  { manifest: tailscale, View: TailscaleView },
  { manifest: mqttButtons, View: MqttButtonsView },
  { manifest: claudeUsage, View: ClaudeUsageView },
  { manifest: codexUsage, View: CodexUsageView },
]
