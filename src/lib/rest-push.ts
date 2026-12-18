import { apiPost } from './api-client'
// A notification when rest ends, sent by the server, so it arrives while another app is in front.
// On iPhone this needs the app opened from the Home Screen (iOS 16.4+); Safari tabs have no PushManager.
export function restPushSupported(key: string | null | undefined): key is string {
  return !!key && typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}
const flag = (userId: string) => `gains-rest-push:${userId}`
export function restPushWanted(userId: string) {
  try { return localStorage.getItem(flag(userId)) === '1' && Notification.permission === 'granted' } catch { return false }
}
export function setRestPushWanted(userId: string, value: boolean) {
  try { if (value) localStorage.setItem(flag(userId), '1'); else localStorage.removeItem(flag(userId)) } catch { /* Not remembered; asked again next time. */ }
}
function decodeKey(key: string) {
  const base64 = (key + '='.repeat((4 - key.length % 4) % 4)).replace(/-/g, '+').replace(/_/g, '/')
  return Uint8Array.from(atob(base64), c => c.charCodeAt(0))
}
async function subscription(key: string) {
  // ready never settles without a registered worker (development builds register none).
  const registration = await Promise.race([navigator.serviceWorker.ready, new Promise<never>((_, reject) => setTimeout(() => reject(new Error('Notifications need the installed app')), 5000))])
  const existing = await registration.pushManager.getSubscription()
  const applicationServerKey = decodeKey(key)
  if (existing) {
    const current = existing.options.applicationServerKey
    // A subscription made with a previous server key cannot receive this server's pushes.
    if (!current || new Uint8Array(current).every((b, i) => b === applicationServerKey[i])) return existing
    await existing.unsubscribe()
  }
  return registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey })
}
// Call directly from a tap: iOS only shows the permission prompt for a user gesture.
export async function enableRestPush(userId: string, key: string): Promise<'granted' | 'denied' | 'failed'> {
  const permission = await Notification.requestPermission()
  if (permission !== 'granted') return 'denied'
  try { await subscription(key); setRestPushWanted(userId, true); return 'granted' } catch { return 'failed' }
}
export async function scheduleRestPush(key: string, restId: number, body: string) {
  const sub = (await subscription(key)).toJSON()
  await apiPost({ action: 'restAlert', alert: { mode: 'schedule', restId, delayMs: Math.max(0, Math.round(restId - Date.now())), body: body.slice(0, 160), subscription: { endpoint: sub.endpoint, keys: sub.keys } } })
}
export async function cancelRestPush(restId: number) {
  await apiPost({ action: 'restAlert', alert: { mode: 'cancel', restId } })
}
