import { apiFetch } from './api';

/** What this device can do about Web Push (US-37, section 8.13). */
export type PushSupport = 'supported' | 'iphone_needs_home_screen' | 'unsupported';

/** iPhones, and iPads, which call themselves "Macintosh" since iPadOS 13 but have touch. */
function isIos(): boolean {
  const ua = navigator.userAgent;
  return /iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}

export function pushSupport(): PushSupport {
  const standalone =
    (navigator as Navigator & { standalone?: boolean }).standalone === true ||
    (typeof window.matchMedia === 'function' &&
      window.matchMedia('(display-mode: standalone)').matches);
  // Safari on iOS takes pushes only from a site added to the home screen (iOS 16.4+).
  if (isIos() && !standalone) return 'iphone_needs_home_screen';
  if (
    !('serviceWorker' in navigator) ||
    typeof window.PushManager !== 'function' ||
    typeof window.Notification !== 'function'
  ) {
    return 'unsupported';
  }
  return 'supported';
}

/** The VAPID key as the bytes `PushManager.subscribe` wants. */
function keyBytes(base64Url: string): Uint8Array<ArrayBuffer> {
  const base64 = (base64Url + '='.repeat((4 - (base64Url.length % 4)) % 4))
    .replace(/-/g, '+')
    .replace(/_/g, '/');
  const raw = atob(base64);
  const bytes = new Uint8Array(new ArrayBuffer(raw.length));
  for (let index = 0; index < raw.length; index++) bytes[index] = raw.charCodeAt(index);
  return bytes;
}

async function send(subscription: PushSubscription): Promise<void> {
  await apiFetch('/push/subscriptions', { method: 'POST', body: subscription.toJSON() });
}

/**
 * On opening the page: whether this device really has a subscription, sent again to the
 * server (which may have dropped it, for one gone or a reset database). Permission alone says
 * nothing about it.
 */
export async function currentPush(): Promise<boolean> {
  if (Notification.permission !== 'granted') return false;
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return false;
  await send(subscription);
  return true;
}

/**
 * Asks for permission (from the click that called it), registers the service worker and sends
 * the subscription to the server. @returns false when the teacher said no.
 */
export async function enablePush(publicKey: string): Promise<boolean> {
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return false;
  const registration = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const subscription =
    (await registration.pushManager.getSubscription()) ??
    (await registration.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(publicKey),
    }));
  await send(subscription);
  return true;
}

/** Stops pushes to this device, here and on the server. */
export async function disablePush(): Promise<void> {
  const registration = await navigator.serviceWorker.getRegistration('/sw.js');
  const subscription = await registration?.pushManager.getSubscription();
  if (!subscription) return;
  await apiFetch('/push/subscriptions', {
    method: 'DELETE',
    body: { endpoint: subscription.endpoint },
  });
  await subscription.unsubscribe();
}
