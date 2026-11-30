import { z } from 'zod'
import { WIDGET_API_VERSION, type WidgetManifest } from '../../api'

/** Payload of actions without data (UI calls invoke(id, 'refresh')). */
const NoPayload = z.union([z.undefined(), z.null(), z.strictObject({})])

/** mqtt:// or mqtts://, host required, port optional, no credentials, path or query. */
export function isMqttUrl(raw: string): boolean {
  try {
    const url = new URL(raw)
    return (
      (url.protocol === 'mqtt:' || url.protocol === 'mqtts:') &&
      url.hostname !== '' &&
      url.username === '' &&
      url.password === '' &&
      (url.pathname === '' || url.pathname === '/') &&
      url.search === '' &&
      url.hash === ''
    )
  } catch {
    return false
  }
}

/** Topic to publish or subscribe exactly: no wildcards, no NUL. */
export function isPlainTopic(topic: string): boolean {
  // eslint-disable-next-line no-control-regex -- NUL is forbidden in MQTT topics
  return topic.length > 0 && !/[#+\u0000]/.test(topic)
}

const Topic = z.string().trim().min(1).max(256).refine(isPlainTopic, {
  error: 'Topic ohne # und +',
})

export const ButtonSchema = z.object({
  label: z.string().trim().min(1).max(32),
  topic: Topic,
  payload: z.string().max(1024).default(''),
  qos: z.union([z.literal(0), z.literal(1)]).default(0),
  retain: z.boolean().default(false),
  /** Optional topic whose messages show the state of this button. */
  statusTopic: z
    .string()
    .trim()
    .max(256)
    .refine((t) => t === '' || isPlainTopic(t), { error: 'Topic ohne # und +' })
    .default(''),
  /** Payload on statusTopic that means "on"; empty = show the raw value. */
  onPayload: z.string().max(256).default(''),
})
export type MqttButton = z.infer<typeof ButtonSchema>

export const configSchema = z.object({
  brokerUrl: z
    .string()
    .trim()
    .max(512)
    .refine((v) => v === '' || isMqttUrl(v), { error: 'mqtt://host:port oder mqtts://host:port' })
    .default(''),
  username: z.string().trim().max(128).default(''),
  clientId: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_-]{0,64}$/)
    .default(''),
  buttons: z.array(ButtonSchema).max(20).default([]),
})
export type MqttButtonsConfig = z.infer<typeof configSchema>

export interface MqttButtonState {
  label: string
  hasStatus: boolean
  /** true/false when onPayload is set and a status message arrived, else null. */
  on: boolean | null
  /** Last status payload (max. 64 chars), null when none arrived. */
  value: string | null
}

export interface MqttButtonsData {
  connected: boolean
  /** Password is sent over plain mqtt:// (readable on the network). */
  insecureAuth: boolean
  buttons: MqttButtonState[]
}

export const PressPayload = z.strictObject({ index: z.number().int().min(0).max(19) })

export const manifest: WidgetManifest<MqttButtonsConfig> = {
  type: 'mqtt-buttons',
  name: 'MQTT-Buttons',
  description: 'Knöpfe, die eine Nachricht an ein MQTT-Topic senden, optional mit Statusanzeige.',
  version: '1.0.0',
  apiVersion: WIDGET_API_VERSION,
  configSchema,
  defaults: { brokerUrl: '', username: '', clientId: '', buttons: [] },
  fields: [
    {
      key: 'brokerUrl',
      label: 'Broker',
      kind: 'text',
      placeholder: 'mqtt://192.168.1.10:1883',
      help: 'mqtt:// (unverschlüsselt) oder mqtts:// (TLS), Port in der Adresse.',
    },
    { key: 'username', label: 'Benutzer', kind: 'text', help: 'Leer = ohne Anmeldung.' },
    {
      key: 'password',
      label: 'Passwort',
      kind: 'secret',
      help: 'Bei mqtt:// geht das Passwort unverschlüsselt über das Netz, besser mqtts://.',
    },
    {
      key: 'clientId',
      label: 'Client-ID',
      kind: 'text',
      help: 'Optional, Buchstaben, Ziffern, _ und -. Leer = automatisch.',
    },
    {
      key: 'buttons',
      label: 'Buttons',
      kind: 'list',
      addLabel: 'Button hinzufügen',
      maxItems: 20,
      itemFields: [
        { key: 'label', label: 'Beschriftung', kind: 'text' },
        { key: 'topic', label: 'Topic', kind: 'text', placeholder: 'z.B. haus/licht/set' },
        { key: 'payload', label: 'Payload', kind: 'text', placeholder: 'z.B. ON' },
        { key: 'qos', label: 'QoS (0 oder 1)', kind: 'number', min: 0, max: 1, step: 1 },
        { key: 'retain', label: 'Retain', kind: 'boolean' },
        {
          key: 'statusTopic',
          label: 'Status-Topic',
          kind: 'text',
          help: 'Optional: Topic, dessen Nachrichten den Zustand zeigen.',
        },
        { key: 'onPayload', label: 'Payload für "an"', kind: 'text', placeholder: 'z.B. ON' },
      ],
    },
  ],
  secrets: ['password'],
  actions: { press: PressPayload, refresh: NoPayload },
}
