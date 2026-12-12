// RiderBike — empêcher la mise en veille de l'écran pendant une séance.
// Wake Lock API si disponible, sinon petite vidéo muette lue en boucle.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { log } from '../ble/log';

let sentinel: WakeLockSentinel | null = null;
let video: HTMLVideoElement | null = null;
let wanted = false;
export let wakeMethod = 'aucune';

export function wakeLockSupported(): boolean {
  return 'wakeLock' in navigator;
}

async function requestApi(): Promise<boolean> {
  if (!wakeLockSupported()) return false;
  try {
    sentinel = await navigator.wakeLock.request('screen');
    sentinel.addEventListener('release', () => {
      if (wanted) log('Anti-veille : verrou relâché par le système');
    });
    return true;
  } catch (e) {
    log(`Anti-veille : Wake Lock refusé (${(e as Error).message})`);
    return false;
  }
}

async function startVideo(): Promise<boolean> {
  if (!video) {
    video = document.createElement('video');
    video.src = `${import.meta.env.BASE_URL}veille.mp4`;
    video.muted = true;
    video.loop = true;
    video.playsInline = true;
    video.setAttribute('playsinline', '');
    video.setAttribute('muted', '');
    Object.assign(video.style, { position: 'fixed', width: '1px', height: '1px', opacity: '0.01', pointerEvents: 'none', bottom: '0', left: '0' });
    document.body.appendChild(video);
  }
  try {
    await video.play();
    return true;
  } catch (e) {
    log(`Anti-veille : vidéo refusée (${(e as Error).message})`);
    return false;
  }
}

/** À appeler depuis un geste de l'utilisateur. */
export async function enableWakeLock(): Promise<string> {
  wanted = true;
  if (await requestApi()) wakeMethod = 'Wake Lock API';
  else if (await startVideo()) wakeMethod = 'vidéo en boucle';
  else wakeMethod = 'aucune (échec)';
  log(`Anti-veille : ${wakeMethod}`);
  return wakeMethod;
}

export async function disableWakeLock(): Promise<void> {
  wanted = false;
  await sentinel?.release().catch(() => undefined);
  sentinel = null;
  video?.pause();
  wakeMethod = 'aucune';
}

export function wakeLockActive(): boolean {
  return wanted && ((!!sentinel && !sentinel.released) || (!!video && !video.paused));
}

// Le verrou est perdu quand l'appli passe en arrière-plan : on le reprend au retour.
document.addEventListener('visibilitychange', () => {
  if (wanted && document.visibilityState === 'visible') {
    if (wakeMethod === 'Wake Lock API') void requestApi();
    else if (video) void video.play().catch(() => undefined);
  }
});
