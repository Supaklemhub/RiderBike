/**
 * Repérage des montées (cols) d'un parcours, d'après son profil d'altitude.
 * Pur et testé : sert à placer le public, les barrières et l'arche du sommet.
 */

export interface Climb {
  /** Distance (m) du pied de la montée. */
  start: number;
  /** Distance (m) du sommet. */
  top: number;
  /** Dénivelé (m) et pente moyenne (%). */
  gain: number;
  avg: number;
  /** Altitude du sommet (m). */
  topAlt: number;
}

/** Montée retenue : au moins `minGain` m de dénivelé à `minAvg` % de moyenne. */
export function findClimbs(alt: ArrayLike<number>, ds: number, closed: boolean, minGain = 100, minAvg = 4): Climb[] {
  const n = alt.length;
  if (n < 3) return [];
  const at = (i: number) => (closed ? alt[((i % n) + n) % n] : alt[Math.max(0, Math.min(n - 1, i))]);
  const win = Math.max(1, Math.round(500 / ds));
  const dip = 20;
  const found: Climb[] = [];
  for (let i = 0; i < n; i++) {
    // Sommet : point le plus haut à ±500 m (premier rencontré en cas d'égalité).
    const a = alt[i];
    let top = true;
    for (let k = 1; k <= win && top; k++) {
      if (!closed && (i - k < 0 || i + k >= n)) {
        if (i + k < n && alt[i + k] > a) top = false;
        if (i - k >= 0 && alt[i - k] >= a) top = false;
        continue;
      }
      if (at(i + k) > a || at(i - k) >= a) top = false;
    }
    if (!top) continue;
    // Pied : on redescend le tracé tant qu'on ne remonte pas de plus de `dip` m au-dessus du point bas.
    let low = a;
    let lowK = 0;
    for (let k = 1; k < n; k++) {
      if (!closed && i - k < 0) break;
      const v = at(i - k);
      if (v > a) break;
      if (v < low) {
        low = v;
        lowK = k;
      } else if (v > low + dip) break;
    }
    // Le pied est là où ça commence vraiment à monter (pas au bout d'une longue vallée en faux plat).
    const step = Math.max(1, Math.round(200 / ds));
    while (lowK > step && (at(i - lowK + step) - at(i - lowK)) / (step * ds) < 0.02) lowK -= step;
    low = at(i - lowK);
    const gain = a - low;
    const len = lowK * ds;
    if (len <= 0) continue;
    const avg = (gain / len) * 100;
    if (gain < minGain || avg < minAvg) continue;
    const startD = (((i - lowK) % n) + n) % n;
    found.push({ start: startD * ds, top: i * ds, gain, avg, topAlt: a });
  }
  // Deux sommets dans la même montée : on garde le plus haut.
  found.sort((p, q) => q.gain - p.gain);
  const keep: Climb[] = [];
  const L = n * ds;
  const inside = (c: Climb, d: number) => {
    const len = (((c.top - c.start) % L) + L) % L;
    const off = (((d - c.start) % L) + L) % L;
    return off <= len;
  };
  for (const c of found) if (!keep.some((k) => inside(k, c.top) || inside(c, k.top))) keep.push(c);
  return keep.sort((p, q) => p.top - q.top);
}
