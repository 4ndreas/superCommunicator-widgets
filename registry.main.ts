/**
 * Main-process registry: one entry per widget type (manifest plus provider
 * factory). Imported by the app's WidgetHost and bundled into the main build.
 * Add new widgets with defineWidget(manifest, createProvider).
 */
import { defineWidget, type MainRegistryEntry } from './api'
import { manifest as claudeUsage } from './widgets/claude-usage/manifest'
import { createProvider as claudeUsageProvider } from './widgets/claude-usage/provider'
import { manifest as clock } from './widgets/clock/manifest'
import { createProvider as clockProvider } from './widgets/clock/provider'
import { manifest as codexUsage } from './widgets/codex-usage/manifest'
import { createProvider as codexUsageProvider } from './widgets/codex-usage/provider'
import { manifest as mqttButtons } from './widgets/mqtt-buttons/manifest'
import { createProvider as mqttButtonsProvider } from './widgets/mqtt-buttons/provider'
import { manifest as onlineCheck } from './widgets/online-check/manifest'
import { createProvider as onlineCheckProvider } from './widgets/online-check/provider'
import { manifest as tailscale } from './widgets/tailscale/manifest'
import { createProvider as tailscaleProvider } from './widgets/tailscale/provider'

export const mainRegistry: readonly MainRegistryEntry[] = [
  defineWidget(clock, clockProvider),
  defineWidget(onlineCheck, onlineCheckProvider),
  defineWidget(tailscale, tailscaleProvider),
  defineWidget(mqttButtons, mqttButtonsProvider),
  defineWidget(claudeUsage, claudeUsageProvider),
  defineWidget(codexUsage, codexUsageProvider),
]
