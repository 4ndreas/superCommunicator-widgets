/**
 * Main-process registry: one entry per widget type (manifest plus provider
 * factory). Imported by the app's WidgetHost and bundled into the main build.
 * Add new widgets here, e.g.
 *   import { manifest as clock } from './widgets/clock/manifest'
 *   import { createProvider as clockProvider } from './widgets/clock/provider'
 *   { manifest: clock, createProvider: clockProvider },
 */
import type { MainRegistryEntry } from './api'

export const mainRegistry: readonly MainRegistryEntry[] = []
