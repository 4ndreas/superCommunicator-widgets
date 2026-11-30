/**
 * mqtt-buttons provider (main process). One MQTT connection per instance,
 * kept open with own reconnect (exponential backoff with jitter, mqtt.js
 * auto-reconnect is off). Subscribes only to the configured status topics.
 * press({ index }) publishes topic and payload from the config; the UI never
 * sends topics or payloads.
 */
import { connect as mqttConnect, type IClientOptions, type MqttClient } from 'mqtt'
import type { ProviderFactory, WidgetProvider } from '../../api'
import { backoffDelay } from '../_shared/poll'
import type { MqttButtonsConfig, MqttButtonsData, MqttButtonState } from './manifest'

export type ConnectFn = (url: string, options: IClientOptions) => MqttClient

export const RECONNECT_BASE_MS = 2000
export const RECONNECT_MAX_MS = 60_000
export const PUBLISH_TIMEOUT_MS = 10_000

/** German text for connection errors (CONNACK codes of MQTT 3.1.1). */
export function describeMqttError(err: unknown): string {
  const code = (err as { code?: unknown } | null)?.code
  switch (code) {
    case 1:
      return 'Broker lehnt die Protokollversion ab.'
    case 2:
      return 'Broker lehnt die Client-ID ab.'
    case 3:
      return 'Broker ist nicht verfügbar.'
    case 4:
      return 'Benutzer oder Passwort abgelehnt.'
    case 5:
      return 'Nicht autorisiert.'
    case 'ECONNREFUSED':
      return 'Verbindung abgelehnt.'
    case 'ENOTFOUND':
    case 'EAI_AGAIN':
      return 'Broker-Name nicht auflösbar.'
    case 'ETIMEDOUT':
      return 'Zeitüberschreitung.'
    default:
      break
  }
  const message = err instanceof Error ? err.message : ''
  if (/certificate|self.signed|CERT_/i.test(message)) return 'Zertifikatsfehler (TLS).'
  if (/timeout/i.test(message)) return 'Zeitüberschreitung.'
  return 'Verbindung zum Broker fehlgeschlagen.'
}

export function createMqttProvider(
  connect: ConnectFn = mqttConnect,
  random: () => number = Math.random,
): ProviderFactory<MqttButtonsConfig, MqttButtonsData> {
  return (ctx): WidgetProvider => {
    const { brokerUrl, username, clientId, buttons } = ctx.config
    let client: MqttClient | null = null
    let connected = false
    let stopped = false
    // Read through a function: closures change `stopped`, TS narrowing cannot see that.
    const isStopped = (): boolean => stopped
    let failures = 0
    let lastError: string | null = null
    /** Plain mqtt:// with a password: the View shows a hint (security review M5, N3). */
    let insecureAuth = false
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null
    const states: MqttButtonState[] = buttons.map((b) => ({
      label: b.label,
      hasStatus: b.statusTopic !== '',
      on: null,
      value: null,
    }))
    const statusTopics = [...new Set(buttons.map((b) => b.statusTopic).filter(Boolean))]

    const data = (): MqttButtonsData => ({
      connected,
      insecureAuth,
      buttons: states.map((s) => ({ ...s })),
    })

    const clearTimer = (): void => {
      if (reconnectTimer) clearTimeout(reconnectTimer)
      reconnectTimer = null
    }

    const closeClient = (): void => {
      const c = client
      client = null
      connected = false
      if (c) {
        c.removeAllListeners()
        // Swallow late errors of the closing socket.
        c.on('error', () => undefined)
        c.end(true)
      }
    }

    const scheduleReconnect = (): void => {
      if (stopped || reconnectTimer) return
      failures++
      const delay = backoffDelay(failures, RECONNECT_BASE_MS, RECONNECT_MAX_MS, random)
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null
        void open()
      }, delay)
    }

    const onDown = (c: MqttClient): void => {
      if (c !== client || stopped) return
      closeClient()
      ctx.publish({
        status: 'offline',
        data: data(),
        error: lastError ?? 'Verbindung zum Broker getrennt.',
      })
      scheduleReconnect()
    }

    const open = async (): Promise<void> => {
      if (stopped) return
      closeClient()
      const password = await ctx.getSecret('password')
      if (isStopped()) return
      insecureAuth = Boolean(password) && brokerUrl.toLowerCase().startsWith('mqtt:')
      const options: IClientOptions = {
        clientId: clientId || `sc-${ctx.instanceId.replace(/^w-/, '')}`,
        clean: true,
        keepalive: 30,
        connectTimeout: 10_000,
        reconnectPeriod: 0,
        protocolVersion: 4,
        ...(username ? { username } : {}),
        ...(password ? { password } : {}),
      }
      let c: MqttClient
      try {
        c = connect(brokerUrl, options)
      } catch (err) {
        lastError = describeMqttError(err)
        ctx.publish({ status: 'error', data: data(), error: lastError })
        scheduleReconnect()
        return
      }
      client = c
      c.on('connect', () => {
        if (c !== client || stopped) return
        connected = true
        failures = 0
        lastError = null
        if (statusTopics.length > 0) {
          c.subscribe(statusTopics, { qos: 0 }, (err) => {
            if (err) ctx.log('warn', 'subscribe failed')
          })
        }
        ctx.publish({ status: 'ok', data: data() })
      })
      c.on('message', (topic, payload) => {
        if (c !== client) return
        const text = payload.toString('utf8').slice(0, 64)
        let changed = false
        for (const [i, b] of buttons.entries()) {
          const s = states[i]
          if (!s || b.statusTopic !== topic) continue
          s.value = text
          s.on = b.onPayload ? text === b.onPayload : null
          changed = true
        }
        if (changed) ctx.publish({ status: 'ok', data: data() })
      })
      c.on('error', (err) => {
        lastError = describeMqttError(err)
        onDown(c)
      })
      c.on('close', () => {
        onDown(c)
      })
    }

    const stop = (): void => {
      stopped = true
      clearTimer()
      closeClient()
    }
    ctx.signal.addEventListener('abort', stop, { once: true })

    /** Reconnect now (manual refresh), unless connected or not configured. */
    const refresh = async (): Promise<void> => {
      if (!brokerUrl || buttons.length === 0 || connected || stopped) return
      clearTimer()
      failures = 0
      await open()
    }

    return {
      async start() {
        if (!brokerUrl) {
          ctx.publish({ status: 'unconfigured', data: null, error: 'Broker nicht eingetragen.' })
          return
        }
        if (buttons.length === 0) {
          ctx.publish({ status: 'unconfigured', data: null, error: 'Keine Buttons eingetragen.' })
          return
        }
        ctx.publish({ status: 'loading', data: data(), error: null })
        await open()
      },
      stop,
      refresh,
      async invoke(action, payload) {
        if (action === 'refresh') {
          await refresh()
          return { ok: true }
        }
        if (action !== 'press') throw new Error('Unbekannte Aktion.')
        const index = (payload as { index: number }).index
        const button = buttons[index]
        if (!button) throw new Error('Button nicht vorhanden.')
        const c = client
        if (!c || !connected) throw new Error('Nicht mit dem Broker verbunden.')
        let timer: ReturnType<typeof setTimeout> | undefined
        try {
          await Promise.race([
            c.publishAsync(button.topic, button.payload, {
              qos: button.qos,
              retain: button.retain,
            }),
            new Promise<never>((_, reject) => {
              timer = setTimeout(() => {
                reject(new Error('Broker hat nicht bestätigt.'))
              }, PUBLISH_TIMEOUT_MS)
            }),
          ])
        } catch (err) {
          throw new Error(
            err instanceof Error && err.message === 'Broker hat nicht bestätigt.'
              ? err.message
              : 'Senden fehlgeschlagen.',
            { cause: err },
          )
        } finally {
          clearTimeout(timer)
        }
        ctx.log('info', `press ${String(index)}`)
        return { ok: true }
      },
    }
  }
}

export const createProvider = createMqttProvider()
