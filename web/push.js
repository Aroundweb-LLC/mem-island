// Web push on this device (MI-136): what Account → Notifications and the page's notice share.
// A browser gives push only with its user's permission, asked from a click of theirs; once given,
// the page keeps this device subscribed on its own, unless its user turned it off here.
import { api } from './legacy.js';

// Which device of the list is this one: the id the board gave its subscription.
const DEVICE_KEY = 'mem-island-push-device';
// "Turn off here" on this device: the page leaves it off.
const OFF_KEY = 'mem-island-push-off';
// "Not now" to the notice on this device: it does not ask again.
const NOT_NOW_KEY = 'mem-island-push-not-now';
// Sent on window when this device's push changed, for whatever shows it to look again.
export const PUSH_CHANGED = 'mem-island-push';

const read = (key) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};
const write = (key, value) => {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    // Storage refused: the page asks again next time.
  }
};
const changed = () => window.dispatchEvent(new Event(PUSH_CHANGED));

export const canPush = () => typeof navigator !== 'undefined' && 'serviceWorker' in navigator && typeof window !== 'undefined' && 'PushManager' in window && 'Notification' in window;
export const rememberedDevice = () => read(DEVICE_KEY);
export const turnedOffHere = () => read(OFF_KEY) === '1';
export const saidNotNow = () => read(NOT_NOW_KEY) === '1';
export function notNow() {
  write(NOT_NOW_KEY, '1');
  changed();
}

/** The VAPID key as the browser takes it. */
export function keyBytes(base64url) {
  const text = atob(base64url.replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0));
}

/** A name for this device in the list: its browser and system, as its user agent says. */
export function deviceLabel(ua = navigator.userAgent) {
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'A browser';
  const system = /iPhone|iPad/.test(ua) ? 'iOS' : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Windows/.test(ua) ? 'Windows' : /Linux/.test(ua) ? 'Linux' : '';
  return system ? `${browser} on ${system}` : browser;
}

async function subscription() {
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/**
 * Where this device stands, from the board's answer (GET /api/notify):
 * `none` (push is not set up on the board, or this browser cannot get it), `here` (it gets them),
 * `denied` (the browser blocks them), `off` (turned off here), `renew` (allowed, but the board does
 * not know it: subscribe again, no question), `ask` (never asked here) or `quiet` (Not now here).
 */
export async function standing(data) {
  if (!data?.push || !canPush()) return 'none';
  const permission = Notification.permission;
  if (permission === 'denied') return 'denied';
  const sub = await subscription().catch(() => null);
  const id = rememberedDevice();
  if (permission === 'granted' && sub && id && data.devices?.some((d) => d.id === id)) return 'here';
  if (turnedOffHere()) return 'off';
  if (permission === 'granted') return 'renew';
  return saidNotNow() ? 'quiet' : 'ask';
}

/** Subscribes this device and tells the board of it; from a click, it asks for the browser's permission. */
export async function turnOn(publicKey) {
  if (Notification.permission !== 'granted' && (await Notification.requestPermission()) !== 'granted') {
    throw new Error('The browser does not allow notifications for the board: allow them in its settings.');
  }
  const reg = await navigator.serviceWorker.register('/sw.js');
  await navigator.serviceWorker.ready;
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  const { endpoint, keys } = sub.toJSON();
  const { device } = await api('POST', '/api/notify/subscriptions', { endpoint, keys, label: deviceLabel() });
  write(DEVICE_KEY, device.id);
  write(OFF_KEY, null);
  changed();
  return device.id;
}

let renewing = null;
/**
 * Subscribes again a device whose permission stands but whose subscription the board no longer
 * has (the browser dropped it, or the push service forgot it): a new one, as the old may be dead.
 * One at a time, whoever asks.
 */
export function renew(publicKey) {
  renewing ??= (async () => {
    try {
      await (await subscription().catch(() => null))?.unsubscribe();
      return await turnOn(publicKey);
    } finally {
      renewing = null;
    }
  })();
  return renewing;
}

/** Turns push off on this device, and the page leaves it off here until its user turns it on again. */
export async function turnOff(id = rememberedDevice()) {
  await (await subscription().catch(() => null))?.unsubscribe();
  if (id) await api('DELETE', `/api/notify/subscriptions/${id}`).catch(() => {});
  write(DEVICE_KEY, null);
  write(OFF_KEY, '1');
  changed();
}
