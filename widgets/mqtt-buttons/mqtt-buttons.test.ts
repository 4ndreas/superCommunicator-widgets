/**
 * Tests against an in-process MQTT broker (aedes, devDependency of the app).
 * Test credentials only; nothing leaves 127.0.0.1.
 */
import net from 'node:net'
import { Aedes } from 'aedes'
import { connect, type MqttClient } from 'mqtt'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  configSchema,
  isMqttUrl,
  isPlainTopic,
  manifest,
  PressPayload,
  type MqttButtonsData,
} from './manifest'
import { createMqttProvider, describeMqttError } from './provider'
import { fakeCtx, waitFor } from '../_shared/fake-ctx'

const USER = 'sc-test'
const PASS = 'test-password-only'

let broker: Aedes
let server: net.Server
let port = 0
let watcher: MqttClient | null = null
const received: { topic: string; payload: string; retain: boolean }[] = []

async function startBroker(listenPort = 0): Promise<void> {
  broker = await Aedes.createBroker({
    authenticate: (_client, username, password, done) => {
      const ok = username === USER && password?.toString() === PASS
      done(null, ok)
    },
  })
  server = net.createServer((socket) => broker.handle(socket))
  await new Promise<void>((r) => server.listen(listenPort, '127.0.0.1', r))
  port = (server.address() as net.AddressInfo).port
}

async function stopBroker(): Promise<void> {
  await new Promise<void>((r) => {
    broker.close(() => {
      r()
    })
  })
  await new Promise<void>((r) =>
    server.close(() => {
      r()
    }),
  )
}

beforeEach(async () => {
  received.length = 0
  await startBroker()
})
afterEach(async () => {
  watcher?.end(true)
  watcher = null
  if (server.listening) await stopBroker()
})

function config(over: Record<string, unknown> = {}) {
  return configSchema.parse({
    brokerUrl: `mqtt://127.0.0.1:${String(port)}`,
    username: USER,
    buttons: [
      { label: 'Licht', topic: 'home/light/set', payload: 'TOGGLE', qos: 1, retain: false },
      {
        label: 'Szene',
        topic: 'home/scene/set',
        payload: 'evening',
        statusTopic: 'home/scene/state',
        onPayload: 'evening',
      },
    ],
    ...over,
  })
}

async function watch(topics: string[]): Promise<MqttClient> {
  const c = connect(`mqtt://127.0.0.1:${String(port)}`, {
    username: USER,
    password: PASS,
    reconnectPeriod: 0,
  })
  await new Promise<void>((resolve, reject) => {
    c.once('connect', () => {
      if (topics.length === 0) {
        resolve()
        return
      }
      c.subscribe(topics, (err) => {
        if (err) reject(err)
        else resolve()
      })
    })
    c.once('error', reject)
  })
  c.on('message', (topic, payload, packet) => {
    received.push({ topic, payload: payload.toString(), retain: packet.retain })
  })
  watcher = c
  return c
}

describe('mqtt-buttons manifest', () => {
  it('broker URL and topics', () => {
    expect(isMqttUrl('mqtt://192.168.1.10:1883')).toBe(true)
    expect(isMqttUrl('mqtts://broker.test')).toBe(true)
    expect(isMqttUrl('mqtt://u:p@broker.test')).toBe(false)
    expect(isMqttUrl('http://broker.test')).toBe(false)
    expect(isMqttUrl('mqtt://broker.test/path')).toBe(false)
    expect(isMqttUrl('ws://broker.test')).toBe(false)
    expect(isPlainTopic('a/b/c')).toBe(true)
    expect(isPlainTopic('a/#')).toBe(false)
    expect(isPlainTopic('a/+/c')).toBe(false)
    expect(configSchema.parse({})).toEqual(manifest.defaults)
    expect(configSchema.safeParse({ buttons: [{ label: 'x', topic: 'a/#' }] }).success).toBe(false)
    expect(configSchema.safeParse({ buttons: [{ label: 'x', topic: 'a', qos: 2 }] }).success).toBe(
      false,
    )
    expect(configSchema.safeParse({ clientId: 'bad id' }).success).toBe(false)
    expect(manifest.secrets).toEqual(['password'])
  })

  it('press payload carries only an index', () => {
    expect(PressPayload.safeParse({ index: 0 }).success).toBe(true)
    expect(PressPayload.safeParse({ index: 0, topic: 'x' }).success).toBe(false)
    expect(PressPayload.safeParse({ index: 20 }).success).toBe(false)
    expect(PressPayload.safeParse({ index: -1 }).success).toBe(false)
  })

  it('error texts', () => {
    expect(describeMqttError(Object.assign(new Error('x'), { code: 5 }))).toBe('Nicht autorisiert.')
    expect(describeMqttError(Object.assign(new Error('x'), { code: 'ECONNREFUSED' }))).toBe(
      'Verbindung abgelehnt.',
    )
    expect(describeMqttError(new Error('self-signed certificate'))).toBe('Zertifikatsfehler (TLS).')
  })
})

describe('mqtt-buttons provider (aedes)', () => {
  it('unconfigured without broker or buttons', async () => {
    const a = fakeCtx(configSchema.parse({}))
    await createMqttProvider()(a).start()
    expect(a.last()).toMatchObject({ status: 'unconfigured', error: 'Broker nicht eingetragen.' })
    const b = fakeCtx(configSchema.parse({ brokerUrl: 'mqtt://127.0.0.1:1' }))
    await createMqttProvider()(b).start()
    expect(b.last()).toMatchObject({ status: 'unconfigured', error: 'Keine Buttons eingetragen.' })
  })

  it('connects with the secret, press publishes topic and payload from the config', async () => {
    await watch(['home/#'])
    const ctx = fakeCtx<ReturnType<typeof config>, MqttButtonsData>(config(), {
      secrets: { password: PASS },
    })
    const p = createMqttProvider()(ctx)
    await p.start()
    await waitFor(() => ctx.last()?.status === 'ok')
    expect(ctx.last()?.data?.connected).toBe(true)
    // Password over plain mqtt:// is flagged.
    expect(ctx.last()?.data?.insecureAuth).toBe(true)
    expect(await p.invoke?.('press', { index: 0 })).toEqual({ ok: true })
    await waitFor(() => received.length >= 1)
    expect(received[0]).toEqual({ topic: 'home/light/set', payload: 'TOGGLE', retain: false })
    await expect(p.invoke?.('press', { index: 7 })).rejects.toThrow(/nicht vorhanden/)
    // Logs never contain the password.
    expect(JSON.stringify(ctx.logs)).not.toContain(PASS)
    expect(JSON.stringify(ctx.states)).not.toContain(PASS)
    await p.stop()
  })

  it('status topic switches the LED; only configured topics are subscribed', async () => {
    const subscribed: string[] = []
    broker.on('subscribe', (subs, client) => {
      if (client.id.startsWith('sc-')) subscribed.push(...subs.map((s) => s.topic))
    })
    const ctx = fakeCtx<ReturnType<typeof config>, MqttButtonsData>(config(), {
      secrets: { password: PASS },
    })
    const p = createMqttProvider()(ctx)
    await p.start()
    await waitFor(() => ctx.last()?.status === 'ok')
    await waitFor(() => subscribed.length > 0)
    expect(subscribed).toEqual(['home/scene/state'])
    const w = await watch([])
    w.publish('home/scene/state', 'evening')
    await waitFor(() => ctx.last()?.data?.buttons[1]?.on === true)
    w.publish('home/scene/state', 'off')
    await waitFor(() => ctx.last()?.data?.buttons[1]?.on === false)
    expect(ctx.last()?.data?.buttons[1]?.value).toBe('off')
    expect(ctx.last()?.data?.insecureAuth).toBe(true)
    expect(ctx.last()?.data?.buttons[0]).toEqual({
      label: 'Licht',
      hasStatus: false,
      on: null,
      value: null,
    })
    await p.stop()
  })

  it('without password: no insecureAuth flag', async () => {
    const ctx = fakeCtx<ReturnType<typeof config>, MqttButtonsData>(config({ username: '' }))
    const p = createMqttProvider(undefined, () => 0.5)(ctx)
    await p.start()
    await waitFor(() => ctx.last()?.status === 'offline')
    expect(ctx.last()?.data?.insecureAuth).toBe(false)
    await p.stop()
  })

  it('wrong password: offline with message, no crash', async () => {
    const ctx = fakeCtx(config(), { secrets: { password: 'wrong' } })
    const p = createMqttProvider(undefined, () => 0.5)(ctx)
    await p.start()
    await waitFor(() => ctx.last()?.status === 'offline')
    expect(ctx.last()?.error).toBe('Nicht autorisiert.')
    await expect(p.invoke?.('press', { index: 0 })).rejects.toThrow(/Nicht mit dem Broker/)
    await p.stop()
  })

  it('broker goes away: offline, then reconnects with backoff', async () => {
    const ctx = fakeCtx<ReturnType<typeof config>, MqttButtonsData>(config(), {
      secrets: { password: PASS },
    })
    const p = createMqttProvider(undefined, () => 0.5)(ctx)
    await p.start()
    await waitFor(() => ctx.last()?.status === 'ok')
    const oldPort = port
    await stopBroker()
    await waitFor(() => ctx.last()?.status === 'offline')
    expect(ctx.last()?.data?.connected).toBe(false)
    await startBroker(oldPort)
    // First retry after 2 s (RECONNECT_BASE_MS), maybe a second one after 4 s.
    await waitFor(() => ctx.last()?.status === 'ok', 9000)
    await p.stop()
  }, 15_000)

  it('stop via abort closes the connection', async () => {
    const clients: string[] = []
    broker.on('clientDisconnect', (c) => clients.push(c.id))
    const ctx = fakeCtx(config(), { secrets: { password: PASS }, instanceId: 'w-abort01' })
    const p = createMqttProvider()(ctx)
    await p.start()
    await waitFor(() => ctx.last()?.status === 'ok')
    ctx.abort.abort()
    await waitFor(() => clients.includes('sc-abort01'))
  })
})
