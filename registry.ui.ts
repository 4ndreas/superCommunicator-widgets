/**
 * UI registry: one entry per widget type (manifest plus View component).
 * Imported by the app UI and bundled into the renderer build. Must not import
 * providers or anything that needs Node.
 */
import type { Component } from 'svelte'
import type { WidgetManifest, WidgetViewProps } from './api'

export interface UiRegistryEntry {
  manifest: WidgetManifest<unknown>
  // never: each View narrows Config and Data; props are contravariant.
  View: Component<WidgetViewProps<never, never>>
}

export const uiRegistry: readonly UiRegistryEntry[] = []
