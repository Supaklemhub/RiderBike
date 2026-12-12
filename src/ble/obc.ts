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

export class ObcRemote extends BleLink {
  private handlers = new Set<(e: ButtonEvent) => void>();
  lastButton = '';
  /** Caractéristique « données de la sortie » (RiderBike Control 0.2 et plus). */
  private tele?: BluetoothRemoteGATTCharacteristic;
  private teleBusy = false;
  private teleErrors = 0;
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
          log(`Télécommande ← ${hex(bytes)} ${events.map((ev) => `${OBC_BUTTONS[ev.id] ?? '0x' + ev.id.toString(16)} ${ev.state ? 'appuyé' : 'relâché'}`).join(', ')}`);
          for (const ev of events) {
            if (ev.state) this.lastButton = OBC_BUTTONS[ev.id] ?? `0x${ev.id.toString(16)}`;
            for (const h of this.handlers) h(ev);
          }
        });
        await c.startNotifications();
        this.tele = undefined;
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
      // Le libellé ne change pas souvent : envoyé quand il change, et toutes les 5 s.
      const now = Date.now();
      if (t.label === this.lastLabel && now - this.labelAt < 5000) frames.pop();
      else {
        this.lastLabel = t.label;
        this.labelAt = now;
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
