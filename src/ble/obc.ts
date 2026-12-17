// RiderBike — télécommande OpenBikeControl (RiderBike Control, BikeControl…).
// Protocole : https://github.com/OpenBikeControl/openbikecontrol-protocol (MIT).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { BleLink, describeError } from './link';
import { hex, log } from './log';

export const OBC = {
  service: 'd273f680-d548-419d-b9d1-fa0472345229',
  buttonState: 'd273f681-d548-419d-b9d1-fa0472345229',
  haptic: 'd273f682-d548-419d-b9d1-fa0472345229',
  appInfo: 'd273f683-d548-419d-b9d1-fa0472345229',
  /** Extension RiderBike (hors protocole) : données de la sortie vers RiderBike Control. */
  telemetry: '5242c001-7a2e-4c51-9e0b-52696465724b',
} as const;

export const OBC_BUTTONS: Record<number, string> = {
  0x01: 'Vitesse +',
  0x02: 'Vitesse −',
  0x10: 'Haut',
  0x11: 'Bas',
  0x12: 'Gauche',
  0x13: 'Droite',
  0x14: 'Valider',
  0x15: 'Retour',
  0x16: 'Menu',
  0x17: 'Accueil',
  0x18: 'Tourner à gauche',
  0x19: 'Tourner à droite',
  0x30: 'Intensité +',
  0x31: 'Intensité −',
  0x32: 'Intervalle suivant',
  0x33: 'Pause',
  0x34: 'Reprise',
  0x37: 'Demi-tour',
  // Extension RiderBike Control (hors protocole) : fin de sortie et réponse à l'envoi.
  0x40: 'Terminer la sortie',
  0x41: 'Enregistrer : oui',
  0x42: 'Enregistrer : non',
  // Boutons libres du Click : appui long pour proposer, appui pour valider ; caméra.
  0x43: 'Terminer (appui long)',
  0x44: 'Pause café (appui long)',
  0x45: 'Caméra suivante',
  // Guidon (0.8.59) : angle analogique, 128 = droit, 1/3 de degré par unité.
  0x46: 'Guidon (angle)',
};

export interface ButtonEvent {
  id: number;
  /** 0 = relâché, 1 = appuyé, 2–255 = valeur analogique. */
  state: number;
}

/** Trame « état des boutons » : [0x01, id, état, id, état…]. */
export function parseButtonFrame(bytes: Uint8Array): ButtonEvent[] {
  if (bytes.length < 3 || bytes[0] !== 0x01) return [];
  const out: ButtonEvent[] = [];
  for (let i = 1; i + 1 < bytes.length; i += 2) out.push({ id: bytes[i], state: bytes[i + 1] });
  return out;
}

/** Message « informations de l'appli » (0x04). Liste vide = tous les boutons. */
export function appInfoFrame(appId: string, version: string, buttons: number[] = []): Uint8Array {
  const enc = new TextEncoder();
  const id = enc.encode(appId).slice(0, 32);
  const ver = enc.encode(version).slice(0, 32);
  return Uint8Array.from([0x04, 0x01, id.length, ...id, ver.length, ...ver, buttons.length, ...buttons]);
}

/** Données de la sortie envoyées à RiderBike Control (écran du téléphone). */
export interface Telemetry {
  powerW: number;
  cadenceRpm: number;
  heartRate: number;
  speedKmh: number;
  gradePct: number;
  /** Braquet 1–24, 0 en ERG. */
  gear: number;
  ring: number;
  cog: number;
  /** Cible ERG (W), 0 sinon. */
  targetW: number;
  paused: boolean;
  riding: boolean;
  /** Pas de données du home trainer. */
  stale: boolean;
  elapsedS: number;
  distanceM: number;
  avgPowerW: number;
  /** Distance jusqu'à la fin du tour (m). */
  lapLeftM: number;
  /** Temps restant du bloc / de la séance (s), undefined hors séance. */
  blockLeftS?: number;
  workoutLeftS?: number;
  /** Libellé du bloc ou nom de la sortie. */
  label: string;
}

const clampInt = (v: number, max: number, min = 0) => Math.max(min, Math.min(max, Math.round(Number.isFinite(v) ? v : 0)));

/**
 * Trois trames de 20 octets au plus (tiennent dans le MTU minimal) :
 * 0x01 instantané, 0x02 cumuls, 0x03 libellé (UTF-8). Entiers petit-boutistes.
 */
export function telemetryFrames(t: Telemetry): Uint8Array[] {
  const a = new DataView(new ArrayBuffer(15));
  a.setUint8(0, 0x01);
  a.setUint16(1, clampInt(t.powerW, 0xffff), true);
  a.setUint8(3, clampInt(t.cadenceRpm, 255));
  a.setUint8(4, clampInt(t.heartRate, 255));
  a.setUint16(5, clampInt(t.speedKmh * 10, 0xffff), true);
  a.setInt16(7, clampInt(t.gradePct * 10, 0x7fff, -0x8000), true);
  a.setUint8(9, clampInt(t.gear, 255));
  a.setUint8(10, clampInt(t.ring, 255));
  a.setUint8(11, clampInt(t.cog, 255));
  a.setUint16(12, clampInt(t.targetW, 0xffff), true);
  a.setUint8(14, (t.paused ? 1 : 0) | (t.riding ? 2 : 0) | (t.stale ? 4 : 0));
  const b = new DataView(new ArrayBuffer(16));
  const u24 = (o: number, v: number) => {
    const x = clampInt(v, 0xffffff);
    b.setUint8(o, x & 0xff);
    b.setUint8(o + 1, (x >> 8) & 0xff);
    b.setUint8(o + 2, (x >> 16) & 0xff);
  };
  b.setUint8(0, 0x02);
  u24(1, t.elapsedS);
  u24(4, t.distanceM);
  b.setUint16(7, clampInt(t.avgPowerW, 0xffff), true);
  b.setUint16(9, clampInt(t.lapLeftM, 0xffff), true);
  b.setUint16(11, t.blockLeftS === undefined ? 0xffff : clampInt(t.blockLeftS, 0xfffe), true);
  u24(13, t.workoutLeftS === undefined ? 0xffffff : Math.min(0xfffffe, t.workoutLeftS));
  // Libellé tronqué sans couper un caractère.
  const enc = new TextEncoder();
  let label = t.label;
  while (enc.encode(label).length > 19) label = label.slice(0, -1);
  const c = Uint8Array.from([0x03, ...enc.encode(label)]);
  return [new Uint8Array(a.buffer), new Uint8Array(b.buffer), c];
}

/** Nombre de points du parcours envoyés (profil et carte). */
export interface RideSummary {
  durationS: number;
  distanceM: number;
  avgPower: number;
  normalizedPower: number;
  kJ: number;
  ascentM: number;
  tss?: number;
  avgHr?: number;
}

/** État de l'envoi vers Intervals.icu affiché par RiderBike Control. */
export const SEND_STATUS = { question: 0, envoi: 1, envoyee: 2, echec: 3, non: 4, 'sans-cle': 5 } as const;

/**
 * Bilan de la sortie terminée (trame 0x07, 20 octets) : durée s u24, distance m u24, puissance moy. u16,
 * normalisée u16, kJ u16, dénivelé m u16, TSS u16 (0xffff absent), FC moy. u8 (0 absente),
 * état de l'envoi u8 (SEND_STATUS), secondes avant l'envoi automatique u8.
 */
export function summaryFrame(s: RideSummary, status: number, left: number): Uint8Array {
  const b = new DataView(new ArrayBuffer(20));
  const u24 = (o: number, v: number) => {
    const x = clampInt(v, 0xffffff);
    b.setUint8(o, x & 0xff);
    b.setUint8(o + 1, (x >> 8) & 0xff);
    b.setUint8(o + 2, (x >> 16) & 0xff);
  };
  b.setUint8(0, 0x07);
  u24(1, s.durationS);
  u24(4, s.distanceM);
  b.setUint16(7, clampInt(s.avgPower, 0xffff), true);
  b.setUint16(9, clampInt(s.normalizedPower, 0xffff), true);
  b.setUint16(11, clampInt(s.kJ, 0xffff), true);
  b.setUint16(13, clampInt(s.ascentM, 0xffff), true);
  b.setUint16(15, s.tss === undefined ? 0xffff : clampInt(s.tss, 0xfffe), true);
  b.setUint8(17, clampInt(s.avgHr ?? 0, 0xff));
  b.setUint8(18, clampInt(status, 0xff));
  b.setUint8(19, clampInt(left, 0xff));
  return new Uint8Array(b.buffer);
}

export const COURSE_POINTS = 120;

/**
 * Parcours pour le profil et la carte de RiderBike Control, en trames de 20 octets au plus :
 * 0x04 en-tête (nombre de points u8, longueur m u24, altitude min dm i16, max dm i16, empreinte u16) ;
 * 0x05 altitudes (indice u8, puis jusqu'à 9 × u16 en dm au-dessus du minimum) ;
 * 0x06 carte (indice u8, puis jusqu'à 4 × (x, z) en m, i16, centrés) ;
 * 0x08 identifiant du parcours réel (UTF-8, 19 octets au plus ; 0.8.21) : RiderBike Control
 * télécharge alors public/parcours/<id>/parcours.json pour sa carte satellite. Absente pour la
 * boucle inventée. Les versions précédentes de RiderBike Control ignorent cette trame.
 * Les points sont régulièrement espacés en distance.
 */
export function courseFrames(length: number, alt: ArrayLike<number>, xs: ArrayLike<number>, zs: ArrayLike<number>, id?: string): Uint8Array[] {
  const n = Math.min(255, alt.length);
  let lo = Infinity;
  let hi = -Infinity;
  let minX = Infinity;
  let maxX = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  for (let i = 0; i < n; i++) {
    lo = Math.min(lo, alt[i]);
    hi = Math.max(hi, alt[i]);
    minX = Math.min(minX, xs[i]);
    maxX = Math.max(maxX, xs[i]);
    minZ = Math.min(minZ, zs[i]);
    maxZ = Math.max(maxZ, zs[i]);
  }
  const cx = (minX + maxX) / 2;
  const cz = (minZ + maxZ) / 2;
  const prof = Array.from({ length: n }, (_, i) => clampInt((alt[i] - lo) * 10, 0xffff));
  const map = Array.from({ length: n }, (_, i) => [clampInt(xs[i] - cx, 0x7fff, -0x8000), clampInt(zs[i] - cz, 0x7fff, -0x8000)]);
  // Empreinte : RiderBike Control ne redessine que si le parcours change.
  let hash = n * 31 + clampInt(length, 0xffffff);
  for (let i = 0; i < n; i++) hash = (hash * 33 + prof[i] + map[i][0] * 7 + map[i][1] * 13) >>> 0;
  const head = new DataView(new ArrayBuffer(11));
  head.setUint8(0, 0x04);
  head.setUint8(1, n);
  const len = clampInt(length, 0xffffff);
  head.setUint8(2, len & 0xff);
  head.setUint8(3, (len >> 8) & 0xff);
  head.setUint8(4, (len >> 16) & 0xff);
  head.setInt16(5, clampInt(lo * 10, 0x7fff, -0x8000), true);
  head.setInt16(7, clampInt(hi * 10, 0x7fff, -0x8000), true);
  head.setUint16(9, hash & 0xffff, true);
  const out = [new Uint8Array(head.buffer)];
  for (let i = 0; i < n; i += 9) {
    const k = Math.min(9, n - i);
    const dv = new DataView(new ArrayBuffer(2 + k * 2));
    dv.setUint8(0, 0x05);
    dv.setUint8(1, i);
    for (let j = 0; j < k; j++) dv.setUint16(2 + j * 2, prof[i + j], true);
    out.push(new Uint8Array(dv.buffer));
  }
  for (let i = 0; i < n; i += 4) {
    const k = Math.min(4, n - i);
    const dv = new DataView(new ArrayBuffer(2 + k * 4));
    dv.setUint8(0, 0x06);
    dv.setUint8(1, i);
    for (let j = 0; j < k; j++) {
      dv.setInt16(2 + j * 4, map[i + j][0], true);
      dv.setInt16(4 + j * 4, map[i + j][1], true);
    }
    out.push(new Uint8Array(dv.buffer));
  }
  if (id) {
    const b = new TextEncoder().encode(id).slice(0, 19);
    out.push(Uint8Array.of(0x08, ...b));
  }
  return out;
}

export class ObcRemote extends BleLink {
  private handlers = new Set<(e: ButtonEvent) => void>();
  lastButton = '';
  /** Caractéristique « données de la sortie » (RiderBike Control 0.2 et plus). */
  private tele?: BluetoothRemoteGATTCharacteristic;
  private teleBusy = false;
  private teleErrors = 0;
  /** Bilan de la sortie terminée (trame 0x07), envoyé chaque seconde tant que la page « Bravo » est ouverte. */
  summary: Uint8Array | null = null;
  /** Trames du parcours, renvoyées à la connexion puis toutes les minutes. */
  courseData: Uint8Array[] = [];
  private courseAt = 0;
  private lastLabel = '';
  private labelAt = 0;

  constructor(version: string) {
    super(
      'Télécommande',
      [
        { filters: [{ services: [OBC.service] }] },
        { filters: [{ namePrefix: 'RiderBike' }], optionalServices: [OBC.service] },
        { acceptAllDevices: true, optionalServices: [OBC.service] },
      ],
      async (server) => {
        const s = await server.getPrimaryService(OBC.service);
        const c = await s.getCharacteristic(OBC.buttonState);
        c.addEventListener('characteristicvaluechanged', (e) => {
          const dv = (e.target as BluetoothRemoteGATTCharacteristic).value!;
          const bytes = new Uint8Array(dv.buffer, dv.byteOffset, dv.byteLength);
          const events = parseButtonFrame(bytes);
          // Guidon (0x46, 0.8.59) : flux continu d'angles, pas noté au Journal.
          if (events.some((ev) => ev.id !== 0x46)) log(`Télécommande ← ${hex(bytes)} ${events.map((ev) => `${OBC_BUTTONS[ev.id] ?? '0x' + ev.id.toString(16)} ${ev.state ? 'appuyé' : 'relâché'}`).join(', ')}`);
          for (const ev of events) {
            if (ev.state && ev.id !== 0x46) this.lastButton = OBC_BUTTONS[ev.id] ?? `0x${ev.id.toString(16)}`;
            for (const h of this.handlers) h(ev);
          }
        });
        await c.startNotifications();
        this.tele = undefined;
        this.courseAt = 0;
        try {
          this.tele = await s.getCharacteristic(OBC.telemetry);
          log('Télécommande : écran de données disponible');
        } catch {
          /* ancienne version ou autre télécommande */
        }
        try {
          const info = await s.getCharacteristic(OBC.appInfo);
          const frame = appInfoFrame('riderbike', version) as BufferSource;
          if (typeof info.writeValueWithResponse === 'function') await info.writeValueWithResponse(frame);
          else await info.writeValue(frame);
          log('Télécommande : informations RiderBike envoyées');
        } catch (e) {
          log(`Télécommande : informations non envoyées (${describeError(e)})`);
        }
      },
    );
  }

  /** Envoie les données de la sortie (une fois par seconde). Ignoré si occupé ou absent. */
  async sendTelemetry(t: Telemetry): Promise<void> {
    const c = this.tele;
    if (!c || this.teleBusy || this.state !== 'connected') return;
    this.teleBusy = true;
    try {
      const frames = telemetryFrames(t);
      if (this.summary) frames.unshift(this.summary);
      // Le libellé ne change pas souvent : envoyé quand il change, et toutes les 5 s.
      const now = Date.now();
      if (t.label === this.lastLabel && now - this.labelAt < 5000) frames.pop();
      else {
        this.lastLabel = t.label;
        this.labelAt = now;
      }
      // Parcours (profil, carte) : à la connexion, puis toutes les minutes.
      if (this.courseData.length && now - this.courseAt > 60_000) {
        frames.unshift(...this.courseData);
        this.courseAt = now;
      }
      // Écritures confirmées : mises en file par le navigateur, pas de tampon saturé.
      for (const f of frames) {
        if (typeof c.writeValueWithResponse === 'function') await c.writeValueWithResponse(f as BufferSource);
        else await c.writeValue(f as BufferSource);
      }
      if (this.teleErrors) log(`Télécommande : données de nouveau envoyées (après ${this.teleErrors} échec(s))`);
      this.teleErrors = 0;
    } catch (e) {
      // Échec passager (opération GATT en cours…) : on réessaie à la seconde suivante.
      this.courseAt = 0;
      if (this.teleErrors++ === 0) log(`Télécommande : données non envoyées (${describeError(e)}), nouvel essai`);
    } finally {
      this.teleBusy = false;
    }
  }

  onButton(fn: (e: ButtonEvent) => void): () => void {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }
}
