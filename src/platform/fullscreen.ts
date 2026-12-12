// RiderBike — plein écran (API Fullscreen, préfixe WebKit compris).
// SPDX-License-Identifier: AGPL-3.0-or-later

type FsElement = HTMLElement & { webkitRequestFullscreen?: () => Promise<void> | void };
type FsDocument = Document & {
  webkitFullscreenElement?: Element | null;
  webkitExitFullscreen?: () => Promise<void> | void;
  webkitFullscreenEnabled?: boolean;
};

export function fullscreenSupported(): boolean {
  const d = document as FsDocument;
  return !!(document.fullscreenEnabled || d.webkitFullscreenEnabled);
}

export function isFullscreen(): boolean {
  const d = document as FsDocument;
  return !!(document.fullscreenElement || d.webkitFullscreenElement);
}

export async function toggleFullscreen(): Promise<string> {
  const d = document as FsDocument;
  const el = document.documentElement as FsElement;
  try {
    if (isFullscreen()) {
      if (document.exitFullscreen) await document.exitFullscreen();
      else await d.webkitExitFullscreen?.();
      return 'sortie du plein écran';
    }
    if (el.requestFullscreen) await el.requestFullscreen({ navigationUI: 'hide' });
    else if (el.webkitRequestFullscreen) await el.webkitRequestFullscreen();
    else return 'API plein écran absente dans ce navigateur';
    return isFullscreen() ? 'plein écran activé' : 'demande envoyée, sans effet visible';
  } catch (e) {
    return `refusé : ${(e as Error).message}`;
  }
}
