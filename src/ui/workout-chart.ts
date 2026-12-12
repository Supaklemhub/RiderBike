// RiderBike — profil de séance dessiné (blocs colorés par zone, curseur de progression).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { totalDuration, zoneColor, type Workout } from '../workout/model';

export function workoutChart(w: Workout, t = -1, height = 120): HTMLCanvasElement {
  const c = document.createElement('canvas');
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const W = 1000;
  c.width = W * dpr;
  c.height = height * dpr;
  c.className = 'wchart';
  c.style.height = `${height}px`;
  const g = c.getContext('2d');
  if (!g) return c;
  g.scale(dpr, dpr);
  const total = totalDuration(w) || 1;
  const maxP = Math.max(1.2, ...w.steps.map((s) => Math.max(s.start, s.end))) * 1.05;
  const y = (p: number) => height - (p / maxP) * (height - 6);
  let acc = 0;
  for (const s of w.steps) {
    const x0 = (acc / total) * W;
    const x1 = ((acc + s.durationS) / total) * W;
    const n = s.start === s.end ? 1 : Math.max(2, Math.ceil((x1 - x0) / 6));
    for (let i = 0; i < n; i++) {
      const a = x0 + ((x1 - x0) * i) / n;
      const b = x0 + ((x1 - x0) * (i + 1)) / n;
      const p = s.start + ((s.end - s.start) * (i + 0.5)) / n;
      g.fillStyle = s.kind === 'libre' ? '#4a5160' : zoneColor(p);
      g.globalAlpha = t >= 0 && acc + (s.durationS * (i + 1)) / n <= t ? 0.45 : 1;
      g.fillRect(a, y(p), Math.max(1, b - a - 0.5), height - y(p));
    }
    acc += s.durationS;
  }
  g.globalAlpha = 1;
  // Ligne FTP.
  g.strokeStyle = 'rgba(255,255,255,.35)';
  g.setLineDash([6, 6]);
  g.beginPath();
  g.moveTo(0, y(1));
  g.lineTo(W, y(1));
  g.stroke();
  g.setLineDash([]);
  if (t >= 0) {
    const x = Math.min(W - 1, (t / total) * W);
    g.fillStyle = '#fff';
    g.fillRect(x - 1.5, 0, 3, height);
  }
  return c;
}
