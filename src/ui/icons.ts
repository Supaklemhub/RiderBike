// RiderBike — icônes au trait dessinées pour l'appli (couleur du texte via currentColor).
// SPDX-License-Identifier: AGPL-3.0-or-later

const P: Record<string, string> = {
  play: '<path d="M8 5.5v13l10.5-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5v14M16 5v14" stroke-width="3"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor" stroke="none"/>',
  camera: '<path d="M3 8.5A1.5 1.5 0 0 1 4.5 7H14a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 14 17H4.5A1.5 1.5 0 0 1 3 15.5z"/><path d="M15.5 10.5 21 7.5v9l-5.5-3"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4"/>',
  sunrise: '<path d="M2.5 18h19M6.5 18a5.5 5.5 0 0 1 11 0M12 3.5v4M9 6l3-2.5L15 6M4 12.5l1.5 1M20 12.5l-1.5 1"/>',
  sunset: '<path d="M2.5 18h19M6.5 18a5.5 5.5 0 0 1 11 0M12 3.5v4M9 5l3 2.5L15 5M4 12.5l1.5 1M20 12.5l-1.5 1"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  rain: '<path d="M7 15a4.5 4.5 0 1 1 1.2-8.8A5.5 5.5 0 0 1 18.5 8 3.5 3.5 0 0 1 18 15z"/><path d="M8 18l-1 2.5M12 18l-1 2.5M16 18l-1 2.5"/>',
  volume: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a7.5 7.5 0 0 1 0 11"/>',
  mute: '<path d="M4 9.5h3.5L12 5.5v13l-4.5-4H4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.6"/><path d="M20 4v4.5h-4.5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  gauge: '<path d="M4 17a8 8 0 1 1 16 0"/><path d="M12 17l4-5"/><circle cx="12" cy="17" r="1.2" fill="currentColor"/>',
  uturn: '<path d="M7 20V10a5 5 0 0 1 10 0v8"/><path d="M13.5 14.5 17 18l3.5-3.5"/>',
  exit: '<path d="M10 5H5v14h5M15 8l4 4-4 4M19 12H9"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  heart: '<path d="M12 20s-8-5-8-10.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15 12 20 12 20z"/>',
  cadence: '<circle cx="12" cy="12" r="3.2"/><path d="M12 12l4.5 5M15.5 18.5h3"/><path d="M20 9a8.5 8.5 0 0 0-14.5-2.5M5.5 3.8v3h3"/>',
  speed: '<path d="M4 16a8 8 0 0 1 16 0"/><path d="M12 16l5-4.5"/><path d="M3 20h18" opacity=".5"/>',
  bolt: '<path d="M13 2.5 5.5 13.5H12l-1 8 7.5-11H12z" fill="currentColor" stroke="none"/>',
  scale: '<path d="M12 4v16M7 20h10M5 8h14"/><path d="M5 8l-2.5 6h5zM19 8l-2.5 6h5z"/>',
  peak: '<path d="M3 19l6.5-11 4 6 2.5-3.5L21 19z"/>',
  route: '<circle cx="6" cy="18" r="2"/><circle cx="18" cy="6" r="2"/><path d="M8 18h7a3 3 0 0 0 0-6H9a3 3 0 0 1 0-6h7"/>',
  climb: '<path d="M3 19h18L21 7z"/>',
  leaf: '<path d="M5 19c0-8 5-14 15-14 0 10-6 15-14 15"/><path d="M5 19l8-8"/>',
  coach: '<path d="M4 5.5h16v10H11l-4.5 3.5v-3.5H4z"/><path d="M8 10.5h8M8 13h5"/>',
  cup: '<path d="M4.5 9h12v5a5 5 0 0 1-5 5h-2a5 5 0 0 1-5-5z"/><path d="M16.5 10.5h1.5a2.5 2.5 0 0 1 0 5h-1.8"/><path d="M8.5 3.5c-.8 1 .8 2-.1 3M12 3.5c-.8 1 .8 2-.1 3"/>',
  jersey: '<path d="M9 3.5 4 6l-1.5 5 3 1.2 1-2.2v10.5h11V10l1 2.2 3-1.2L20 6l-5-2.5a3 3 0 0 1-6 0z"/>',
  palette: '<path d="M12 3.5a8.5 8.5 0 1 0 0 17c1.4 0 1.8-1 1.3-2-.6-1.1.1-2.5 1.5-2.5H17a3.5 3.5 0 0 0 3.5-3.5c0-5-4-9-8.5-9z"/><circle cx="8" cy="10.5" r="1"/><circle cx="12" cy="7.5" r="1"/><circle cx="16" cy="10.5" r="1"/>',
  helmet: '<path d="M3 16a9 8 0 0 1 18 0z"/><path d="M8.5 8.5 10 16M14 8l.5 8M18 11l-.5 5"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  lock: '<rect x="5" y="10.5" width="14" height="10" rx="2"/><path d="M8 10.5V7.5a4 4 0 0 1 8 0v3"/>',
  wheel: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5.5"/><circle cx="12" cy="12" r="1.3"/>',
  home: '<path d="M3.5 11 12 4l8.5 7"/><path d="M6 9.5V20h4.5v-5.5h3V20H18V9.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5z" fill="currentColor"/>',
  flag: '<path d="M5 21V4M5 4.5h11l-2 4 2 4H5"/>',
  bike: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h6l2 7M10 9l2.5 7H6M14.5 6h2.5l-1 3M8.5 7H11"/>',
};

/** Icône SVG en ligne (24 × 24, trait de 2). */
export function iconSvg(name: string, size = 20): string {
  return `<svg class="ico" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? ''}</svg>`;
}

/** Élément <span> contenant l'icône. */
export function ico(name: string, size = 20): HTMLElement {
  const s = document.createElement('span');
  s.className = 'ico-w';
  s.innerHTML = iconSvg(name, size);
  return s;
}
