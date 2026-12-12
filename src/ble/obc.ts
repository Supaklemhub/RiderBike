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

export class ObcRemote extends BleLink {
  private handlers = new Set<(e: ButtonEvent) => void>();
  lastButton = '';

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

  onButton(fn: (e: ButtonEvent) => void): () => void {
    this.handlers.add(fn);
    return () => this.handlers.delete(fn);
  }
}
