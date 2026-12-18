import { test } from 'node:test'
import assert from 'node:assert/strict'
import webpush from 'web-push'

const keys = webpush.generateVAPIDKeys()
process.env.APP_ORIGIN = 'https://gains.test'; process.env.BETTER_AUTH_URL = 'https://gains.test/api/auth'
process.env.VAPID_PUBLIC_KEY = keys.publicKey; process.env.VAPID_PRIVATE_KEY = keys.privateKey
const subscription = { endpoint: 'https://web.push.apple.com/QGuQyavXutnMH3k', keys: { p256dh: 'BNcRdreALRFXTkOOUHK1EtK2wtaz5Ry4YfYCA_0QTpQtUbVlUls0VJXg7A8u-Ts1XbjhazAkj7I99e8QcYP7DkM', auth: 'tBHItJI5svbpez7KI4CCXg' } }

test('rest alerts send one push at the end of the latest rest, honour cancels, and only reach push services', async t => {
  const { restAlert, restAlertSchema } = await import('../src/server/rest-alerts')
  const sent: { endpoint: string; payload: string }[] = []
  t.mock.method(webpush, 'sendNotification', async (sub: { endpoint: string }, payload: string) => { sent.push({ endpoint: sub.endpoint, payload }); return { statusCode: 201, body: '', headers: {} } })
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const schedule = (restId: number, delayMs: number) => restAlert('athlete', restAlertSchema.parse({ mode: 'schedule', restId, delayMs, subscription, body: 'Up next: Squat · set 2' }))

  schedule(1, 90000)
  t.mock.timers.tick(89999); assert.equal(sent.length, 0)
  t.mock.timers.tick(1); assert.equal(sent.length, 1, 'Push at rest end')
  assert.deepEqual(JSON.parse(sent[0].payload), { title: 'Rest complete', body: 'Up next: Squat · set 2', tag: 'gains-rest' })

  schedule(2, 60000); restAlert('athlete', { mode: 'cancel', restId: 2 })
  t.mock.timers.tick(60000); assert.equal(sent.length, 1, 'Skipping rest cancels the push')

  schedule(3, 60000); schedule(4, 120000)
  restAlert('athlete', { mode: 'cancel', restId: 3 })
  t.mock.timers.tick(60000); assert.equal(sent.length, 1, 'A new rest replaces the previous alert')
  t.mock.timers.tick(60000); assert.equal(sent.length, 2, 'A stale cancel leaves the newer rest alone')

  for (const endpoint of ['https://attacker.example/push', 'http://web.push.apple.com/x', 'https://web.push.apple.com.evil.test/x'])
    assert.equal(restAlertSchema.safeParse({ mode: 'schedule', restId: 5, delayMs: 1000, body: '', subscription: { ...subscription, endpoint } }).success, false, endpoint)
  assert.equal(restAlertSchema.safeParse({ mode: 'schedule', restId: 5, delayMs: 3600001, body: '', subscription }).success, false, 'Bounded delay')
})
