// RiderBike — fichier .fit d'une sortie (format Garmin FIT, lu par Intervals.icu, Strava…).
// Écrit à la main, sans bibliothèque : en-tête, messages de définition puis de données, CRC.
// SPDX-License-Identifier: AGPL-3.0-or-later

/** Un point par seconde, tel qu'enregistré par la sortie. */
export interface FitPoint {
  /** Secondes depuis le départ. */
  t: number;
  /** Puissance (W). */
  p: number;
  /** Cadence (tr/min). */
  c: number;
  /** Fréquence cardiaque (bpm, 0 si absente). */
  hr: number;
  /** Vitesse (km/h). */
  v: number;
  /** Distance cumulée (m). */
  d: number;
  /** Altitude (m). */
  alt: number;
}

export interface FitRide {
  /** Départ (ms depuis 1970). */
  startedAt: number;
  points: FitPoint[];
  /** Décalage de l'heure locale (minutes, comme Date.getTimezoneOffset). */
  tzOffsetMin?: number;
}

/** Résumé calculé comme les applis d'analyse (puissance normalisée sur 30 s glissantes, etc.). */
export interface RideStats {
  durationS: number;
  distanceM: number;
  avgPower: number;
  maxPower: number;
  normalizedPower: number;
  avgHr: number;
  maxHr: number;
  avgCadence: number;
  kJ: number;
  ascentM: number;
  /** Intensité (NP / FTP) et charge (TSS), si la FTP est connue. */
  intensity?: number;
  tss?: number;
}

export function rideStats(points: FitPoint[], ftp?: number): RideStats {
  const n = points.length;
  if (!n) return { durationS: 0, distanceM: 0, avgPower: 0, maxPower: 0, normalizedPower: 0, avgHr: 0, maxHr: 0, avgCadence: 0, kJ: 0, ascentM: 0 };
  let p = 0, maxP = 0, hr = 0, nHr = 0, maxHr = 0, cad = 0, nCad = 0, asc = 0;
  for (let i = 0; i < n; i++) {
    const s = points[i];
    p += s.p;
    maxP = Math.max(maxP, s.p);
    if (s.hr > 0) {
      hr += s.hr;
      nHr++;
      maxHr = Math.max(maxHr, s.hr);
    }
    if (s.c > 0) {
      cad += s.c;
      nCad++;
    }
    if (i > 0 && s.alt > points[i - 1].alt) asc += s.alt - points[i - 1].alt;
  }
  // Puissance normalisée : moyenne glissante sur 30 s, puissance 4, moyenne, racine 4.
  let np = p / n;
  if (n >= 30) {
    let win = 0, sum4 = 0, k = 0;
    for (let i = 0; i < n; i++) {
      win += points[i].p;
      if (i >= 30) win -= points[i - 30].p;
      if (i >= 29) {
        sum4 += (win / 30) ** 4;
        k++;
      }
    }
    np = (sum4 / k) ** 0.25;
  }
  const durationS = points[n - 1].t - points[0].t + 1;
  const st: RideStats = {
    durationS,
    distanceM: points[n - 1].d,
    avgPower: Math.round(p / n),
    maxPower: maxP,
    normalizedPower: Math.round(np),
    avgHr: nHr ? Math.round(hr / nHr) : 0,
    maxHr,
    avgCadence: nCad ? Math.round(cad / nCad) : 0,
    kJ: Math.round(p / 1000),
    ascentM: Math.round(asc),
  };
  if (ftp && ftp > 0) {
    const ifac = np / ftp;
    st.intensity = Math.round(ifac * 100) / 100;
    st.tss = Math.round(((n * np * ifac) / (ftp * 3600)) * 100);
  }
  return st;
}

// ---------------------------------------------------------------- encodage FIT

const FIT_EPOCH = 631065600; // 1989-12-31T00:00:00Z en secondes Unix

const CRC_TABLE = [0x0000, 0xcc01, 0xd801, 0x1400, 0xf001, 0x3c00, 0x2800, 0xe401, 0xa001, 0x6c00, 0x7800, 0xb401, 0x5000, 0x9c01, 0x8801, 0x4400];

export function fitCrc(bytes: Uint8Array, crc = 0): number {
  for (const b of bytes) {
    let tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[b & 0xf];
    tmp = CRC_TABLE[crc & 0xf];
    crc = (crc >> 4) & 0x0fff;
    crc = crc ^ tmp ^ CRC_TABLE[(b >> 4) & 0xf];
  }
  return crc;
}

/** Types de base FIT : [code, taille, valeur invalide]. */
const T = {
  enum: [0x00, 1, 0xff],
  uint8: [0x02, 1, 0xff],
  uint16: [0x84, 2, 0xffff],
  uint32: [0x86, 4, 0xffffffff],
  uint32z: [0x8c, 4, 0],
} as const;
type Base = keyof typeof T;
type Field = [num: number, type: Base];

class Writer {
  private buf = new Uint8Array(4096);
  private len = 0;
  private defined = new Map<number, string>();

  private grow(n: number): void {
    if (this.len + n <= this.buf.length) return;
    const b = new Uint8Array(Math.max(this.buf.length * 2, this.len + n));
    b.set(this.buf.subarray(0, this.len));
    this.buf = b;
  }

  private u8(v: number): void {
    this.grow(1);
    this.buf[this.len++] = v & 0xff;
  }

  private put(v: number, size: number): void {
    for (let i = 0; i < size; i++) this.u8(Math.floor(v / 2 ** (8 * i)));
  }

  /** Message de données (définition écrite au besoin, type local = 0 à 15). */
  msg(local: number, global: number, fields: Field[], values: (number | undefined)[]): void {
    const key = `${global}:${fields.map((f) => f.join('/')).join(',')}`;
    if (this.defined.get(local) !== key) {
      this.u8(0x40 | local);
      this.u8(0); // réservé
      this.u8(0); // petit-boutiste
      this.put(global, 2);
      this.u8(fields.length);
      for (const [num, type] of fields) {
        this.u8(num);
        this.u8(T[type][1]);
        this.u8(T[type][0]);
      }
      this.defined.set(local, key);
    }
    this.u8(local);
    fields.forEach(([, type], i) => {
      const [, size, invalid] = T[type];
      const v = values[i];
      const max = 2 ** (8 * size) - 1;
      this.put(v === undefined || !Number.isFinite(v) || v < 0 || v > max ? invalid : Math.round(v), size);
    });
  }

  file(): Uint8Array {
    const data = this.buf.subarray(0, this.len);
    const head = new Uint8Array(14);
    const dv = new DataView(head.buffer);
    dv.setUint8(0, 14);
    dv.setUint8(1, 0x20); // protocole 2.0
    dv.setUint16(2, 2132, true); // version du profil 21.32
    dv.setUint32(4, data.length, true);
    head.set([0x2e, 0x46, 0x49, 0x54], 8); // « .FIT »
    dv.setUint16(12, fitCrc(head.subarray(0, 12)), true);
    const out = new Uint8Array(14 + data.length + 2);
    out.set(head);
    out.set(data, 14);
    const crc = fitCrc(out.subarray(0, 14 + data.length));
    out[out.length - 2] = crc & 0xff;
    out[out.length - 1] = crc >> 8;
    return out;
  }
}

/** Fichier .fit d'une sortie sur home trainer (sport vélo, sortie virtuelle). */
export function encodeFit(ride: FitRide): Uint8Array {
  const w = new Writer();
  const pts = ride.points;
  const t0 = Math.round(ride.startedAt / 1000) - FIT_EPOCH;
  const tEnd = t0 + (pts.length ? pts[pts.length - 1].t : 0);
  const st = rideStats(pts);
  const elapsedMs = (tEnd - t0 + 1) * 1000;
  const timerMs = pts.length * 1000;
  const CYCLING = 2;
  const VIRTUAL = 58;

  // file_id : activité, fabricant « développement ».
  w.msg(0, 0, [[0, 'enum'], [1, 'uint16'], [2, 'uint16'], [3, 'uint32z'], [4, 'uint32']], [4, 255, 1, (t0 & 0x7fffffff) || 1, t0]);
  // event : départ du chronomètre.
  w.msg(1, 21, [[253, 'uint32'], [0, 'enum'], [1, 'enum']], [t0, 0, 0]);
  // record : un point par seconde.
  const recF: Field[] = [[253, 'uint32'], [5, 'uint32'], [6, 'uint16'], [2, 'uint16'], [7, 'uint16'], [3, 'uint8'], [4, 'uint8']];
  for (const s of pts) {
    w.msg(2, 20, recF, [t0 + s.t, s.d * 100, (s.v / 3.6) * 1000, (s.alt + 500) * 5, s.p, s.hr > 0 ? s.hr : undefined, s.c]);
  }
  // event : arrêt du chronomètre.
  w.msg(1, 21, [[253, 'uint32'], [0, 'enum'], [1, 'enum']], [tEnd, 0, 4]);
  // lap : un seul tour.
  w.msg(3, 19,
    [[253, 'uint32'], [2, 'uint32'], [7, 'uint32'], [8, 'uint32'], [9, 'uint32'], [0, 'enum'], [1, 'enum'], [25, 'enum'], [39, 'enum'], [19, 'uint16'], [20, 'uint16'], [15, 'uint8'], [16, 'uint8'], [17, 'uint8'], [21, 'uint16']],
    [tEnd, t0, elapsedMs, timerMs, st.distanceM * 100, 9, 1, CYCLING, VIRTUAL, st.avgPower, st.maxPower, st.avgHr || undefined, st.maxHr || undefined, st.avgCadence || undefined, st.ascentM]);
  // session.
  w.msg(4, 18,
    [[253, 'uint32'], [2, 'uint32'], [7, 'uint32'], [8, 'uint32'], [9, 'uint32'], [0, 'enum'], [1, 'enum'], [5, 'enum'], [6, 'enum'], [20, 'uint16'], [21, 'uint16'], [16, 'uint8'], [17, 'uint8'], [18, 'uint8'], [22, 'uint16'], [34, 'uint16'], [25, 'uint16'], [26, 'uint16'], [28, 'enum']],
    [tEnd, t0, elapsedMs, timerMs, st.distanceM * 100, 8, 1, CYCLING, VIRTUAL, st.avgPower, st.maxPower, st.avgHr || undefined, st.maxHr || undefined, st.avgCadence || undefined, st.ascentM, st.normalizedPower, 0, 1, 0]);
  // activity.
  const tz = -(ride.tzOffsetMin ?? 0) * 60;
  w.msg(5, 34, [[253, 'uint32'], [0, 'uint32'], [1, 'uint16'], [2, 'enum'], [3, 'enum'], [4, 'enum'], [5, 'uint32']], [tEnd, timerMs, 1, 0, 26, 1, tEnd + tz]);
  return w.file();
}
