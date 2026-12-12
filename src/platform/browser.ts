// RiderBike — détection du navigateur et des capacités.
// SPDX-License-Identifier: AGPL-3.0-or-later

export interface BrowserInfo {
  name: string;
  isIOS: boolean;
  isAndroid: boolean;
  bluetooth: boolean;
  standalone: boolean;
  displayMode: string;
}

export function detectBrowser(): BrowserInfo {
  const ua = navigator.userAgent;
  const isIPadOS = /Macintosh/.test(ua) && navigator.maxTouchPoints > 1;
  const isIOS = /iPhone|iPad|iPod/.test(ua) || isIPadOS;
  const isAndroid = /Android/.test(ua);
  const bluetooth = 'bluetooth' in navigator && !!navigator.bluetooth;
  const modes = ['fullscreen', 'standalone', 'minimal-ui', 'browser'];
  const displayMode = modes.find((m) => matchMedia(`(display-mode: ${m})`).matches) ?? 'inconnu';
  const standalone = displayMode !== 'browser' || (navigator as unknown as { standalone?: boolean }).standalone === true;
  let name: string;
  if (/Bluefy/i.test(ua)) name = 'Bluefy';
  else if (isIOS && bluetooth) name = 'Bluefy (probable)';
  else if (isIOS) name = 'Safari iOS';
  else if (/EdgA?\//.test(ua)) name = 'Edge';
  else if (/SamsungBrowser/.test(ua)) name = 'Samsung Internet';
  else if (/Firefox\//.test(ua)) name = 'Firefox';
  else if (/Chrome\//.test(ua)) name = isAndroid ? 'Chrome Android' : 'Chrome';
  else if (/Safari\//.test(ua)) name = 'Safari';
  else name = 'Navigateur inconnu';
  return { name, isIOS, isAndroid, bluetooth, standalone, displayMode };
}
