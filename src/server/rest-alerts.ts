import webpush from 'web-push'
import { z } from 'zod'
import { DomainError } from '../lib/domain'
import { config } from './config'
// iOS suspends a backgrounded page, so its in-page beep cannot sound while the athlete is in another app.
// A Web Push sent when the rest ends reaches the installed app's service worker even then.
// ponytail: one process, alerts held in memory. A restart during a rest drops that alert (the in-page beep still works);
// move to shared storage only if deploying multiple app processes.
// Push services require an https (or mailto) contact, so rest notifications are off on plain-http development origins.
const publicKey = process.env.VAPID_PUBLIC_KEY, privateKey = process.env.VAPID_PRIVATE_KEY
export const pushKey = publicKey && privateKey && config.origin.startsWith('https://') ? publicKey : null
if (pushKey) webpush.setVapidDetails(config.origin, pushKey, privateKey!)
// The server POSTs to the subscription endpoint, so accept only the browsers' push services: never an arbitrary URL.
const pushHosts = [/^web\.push\.apple\.com$/, /^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /\.notify\.windows\.com$/]
export const subscriptionSchema = z.object({
  endpoint: z.url().max(2048).refine(u => { const url = new URL(u); return url.protocol === 'https:' && pushHosts.some(h => h.test(url.hostname)) }, 'Unsupported push service'),
  keys: z.object({ p256dh: z.string().min(1).max(256), auth: z.string().min(1).max(64) }),
})
export const restAlertSchema = z.discriminatedUnion('mode', [
  z.strictObject({ mode: z.literal('schedule'), restId: z.number().int().positive(), delayMs: z.number().int().min(0).max(3600000), subscription: subscriptionSchema, body: z.string().max(160) }),
  z.strictObject({ mode: z.literal('cancel'), restId: z.number().int().positive() }),
])
type Pending = { restId: number; timer: NodeJS.Timeout }
const pending = new Map<string, Pending>()
export function restAlert(userId: string, request: z.infer<typeof restAlertSchema>) {
  if (request.mode === 'cancel') {
    // Only the rest the client means: a late cancel must not remove a newer rest's alert.
    const current = pending.get(userId)
    if (current?.restId === request.restId) { clearTimeout(current.timer); pending.delete(userId) }
    return { scheduled: false }
  }
  if (!pushKey) throw new DomainError('VALIDATION', 'Rest notifications are not configured on this server')
  // One rest at a time per athlete: a new rest replaces the previous alert.
  const previous = pending.get(userId); if (previous) clearTimeout(previous.timer)
  const { restId, subscription, body } = request
  const timer = setTimeout(() => {
    if (pending.get(userId)?.timer === timer) pending.delete(userId)
    const payload = JSON.stringify({ title: 'Rest complete', body: body || 'Ready for your next set', tag: 'gains-rest' })
    // TTL: a notification arriving more than a minute late is no longer useful.
    webpush.sendNotification(subscription, payload, { TTL: 60, urgency: 'high' }).catch(e => {
      // 404/410: the subscription is gone; the client subscribes again on its next rest.
      if (e?.statusCode !== 404 && e?.statusCode !== 410) console.error('GAINS rest alert failed:', JSON.stringify({ status: e?.statusCode ?? null, message: e instanceof Error ? e.message : 'unknown' }))
    })
  }, request.delayMs)
  timer.unref()
  pending.set(userId, { restId, timer })
  return { scheduled: true }
}
