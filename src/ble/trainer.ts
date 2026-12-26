// RiderBike — home trainer FTMS (ou capteur de puissance en secours).
// SPDX-License-Identifier: AGPL-3.0-or-later

import { live } from '../app/live';
import {
  FTMS,
  OP_NAMES,
  RESULT_NAMES,
  cmdRequestControl,
  cmdSimulation,
  cmdStart,
  cmdStop,
  cmdTargetPower,
  crankCadence,
  parseCpResponse,
  parseCscCrank,
  parsePowerCrank,
  type CrankRevs,
  parseCyclingPower,
  parseHeartRate,
  parseFeatures,
  parseIndoorBikeData,
  parsePowerRange,
  parseTenthRange,
  type Features,
  type Range,
} from './ftms-protocol';
import { BleLink, WrongDeviceError, describeError } from './link';
import { hex, log } from './log';

export type TrainerMode = { kind: 'none' } | { kind: 'erg'; watts: number } | { kind: 'sim'; grade: number; cw: number };

export class Trainer extends BleLink {
  features?: Features;
  powerRange?: Range;
  resistanceRange?: Range;
  inclinationRange?: Range;
  isFtms = false;
  mode: TrainerMode = { kind: 'none' };
  verbose = false;
  private cp?: BluetoothRemoteGATTCharacteristic;
  private pending?: { op: number; resolve: (r: number) => void };
  private queue: Promise<unknown> = Promise.resolve();

  constructor() {
    super(
      'Home trainer',
      [
        // Même forme que la recherche de la cadence, qui s'ouvre dans Bluefy (0x180a retiré).
        { filters: [{ services: [FTMS.service] }, { services: [0x1818] }], optionalServices: [FTMS.service, 0x1818, 0x1816] },
        { filters: [{ services: [FTMS.service] }] },
        { acceptAllDevices: true, optionalServices: [FTMS.service, 0x1818] },
      ],
      (server) => this.prepare(server),
    );
  }

  private async prepare(server: BluetoothRemoteGATTServer): Promise<void> {
    this.cp = undefined;
    let ftms: BluetoothRemoteGATTService | undefined;
    try {
      ftms = await server.getPrimaryService(FTMS.service);
    } catch {
      ftms = undefined;
    }
    this.isFtms = !!ftms;
    if (!ftms) {
      // Secours : capteur de puissance seul (pas de pilotage).
      const cps = await server.getPrimaryService(0x1818);
      const m = await cps.getCharacteristic(0x2a63);
      m.addEventListener('characteristicvaluechanged', (e) => {
        const dv = (e.target as BluetoothRemoteGATTCharacteristic).value!;
        const p = parseCyclingPower(dv);
        if (this.verbose) log(`Puissance ← ${hex(dv)}`);
        if (p !== undefined) live.update({ powerW: p }, 'capteur de puissance');
      });
      await m.startNotifications();
      log('Home trainer : capteur de puissance seul (pas de FTMS, pas de pilotage)');
      return;
    }

    const read = async (uuid: number) => {
      try {
        const c = await ftms!.getCharacteristic(uuid);
        return await c.readValue();
      } catch {
        return undefined;
      }
    };
    const feat = await read(FTMS.feature);
    if (feat) {
      this.features = parseFeatures(feat);
      const f = this.features;
      log(`FTMS fonctions [${hex(feat)}] : ERG ${f.power ? 'oui' : 'non'}, pente ${f.simulation ? 'oui' : 'non'}, résistance ${f.resistance ? 'oui' : 'non'}`);
    }
    const pr = await read(FTMS.powerRange);
    if (pr) {
      this.powerRange = parsePowerRange(pr);
      log(`FTMS plage de puissance : ${this.powerRange.min}–${this.powerRange.max} W (pas ${this.powerRange.step})`);
    }
    const rr = await read(FTMS.resistanceRange);
    if (rr) {
      this.resistanceRange = parseTenthRange(rr);
      log(`FTMS plage de résistance : ${this.resistanceRange.min}–${this.resistanceRange.max}`);
    }
    const ir = await read(FTMS.inclinationRange);
    if (ir) {
      this.inclinationRange = parseTenthRange(ir);
      log(`FTMS plage d'inclinaison : ${this.inclinationRange.min}–${this.inclinationRange.max} %`);
    }

    const ibd = await ftms.getCharacteristic(FTMS.indoorBikeData);
    ibd.addEventListener('characteristicvaluechanged', (e) => {
      const dv = (e.target as BluetoothRemoteGATTCharacteristic).value!;
      if (this.verbose) log(`FTMS données ← ${hex(dv)}`);
      const d = parseIndoorBikeData(dv);
      live.update(
        { powerW: d.powerW, cadenceRpm: live.cadenceSensor ? undefined : d.cadenceRpm, speedKmh: d.speedKmh, heartRate: d.heartRate || undefined },
        'home trainer',
      );
    });
    await ibd.startNotifications();

    try {
      const st = await ftms.getCharacteristic(FTMS.status);
      st.addEventListener('characteristicvaluechanged', (e) => {
        log(`FTMS état ← ${hex((e.target as BluetoothRemoteGATTCharacteristic).value!)}`);
      });
      await st.startNotifications();
    } catch {
      /* facultatif */
    }

    try {
      this.cp = await ftms.getCharacteristic(FTMS.controlPoint);
      this.cp.addEventListener('characteristicvaluechanged', (e) => {
        const dv = (e.target as BluetoothRemoteGATTCharacteristic).value!;
        const r = parseCpResponse(dv);
        log(`FTMS réponse ← ${hex(dv)}${r ? ` (${OP_NAMES[r.request] ?? r.request} : ${RESULT_NAMES[r.result] ?? r.result})` : ''}`);
        if (r && this.pending && this.pending.op === r.request) {
          this.pending.resolve(r.result);
          this.pending = undefined;
        }
      });
      await this.cp.startNotifications();
      await this.command(cmdRequestControl());
      await this.command(cmdStart());
      // Après une reconnexion : on réapplique le mode en cours.
      await this.applyMode();
    } catch (e) {
      log(`FTMS : pilotage indisponible (${(e as Error).message})`);
      this.cp = undefined;
    }
  }

  get canControl(): boolean {
    return !!this.cp && this.state === 'connected';
  }

  /** Envoie une commande et attend la réponse (2 s max). Les commandes sont mises en file. */
  command(bytes: Uint8Array): Promise<number> {
    const run = async (): Promise<number> => {
      const cp = this.cp;
      if (!cp) throw new Error('pas de point de contrôle FTMS');
      const op = bytes[0];
      // Chaque commande a son minuteur, qui ne touche qu'à elle : celui de la précédente effaçait
      // l'attente en cours et la file restait bloquée pour toute la sortie (0.23.8).
      let timeout = 0;
      const result = new Promise<number>((resolve) => {
        const mine = { op, resolve: (r: number) => { window.clearTimeout(timeout); resolve(r); } };
        this.pending = mine;
        timeout = window.setTimeout(() => {
          if (this.pending === mine) this.pending = undefined;
          resolve(-1);
        }, 2000);
      });
      log(`FTMS commande → ${hex(bytes)} (${OP_NAMES[op] ?? op})`);
      // Une écriture qui ne rend jamais la main (vu sur des navigateurs iPad) bloquait toute la suite.
      let timer = 0;
      await Promise.race([
        typeof cp.writeValueWithResponse === 'function' ? cp.writeValueWithResponse(bytes as BufferSource) : cp.writeValue(bytes as BufferSource),
        new Promise<never>((_, reject) => (timer = window.setTimeout(() => reject(new Error('écriture Bluetooth sans réponse')), 3000))),
      ]).finally(() => window.clearTimeout(timer));
      const r = await result;
      if (r === -1) log(`FTMS : pas de réponse à « ${OP_NAMES[op] ?? op} »`);
      return r;
    };
    const p = this.queue.then(run, run);
    this.queue = p.catch(() => undefined);
    return p;
  }

  async setErg(watts: number): Promise<void> {
    this.mode = { kind: 'erg', watts };
    await this.applyMode();
  }

  /** `cw` : résistance d'air (kg/m), réaliste par défaut (0,2 ; 0,51 auparavant). */
  async setGrade(grade: number, cw = 0.2): Promise<void> {
    this.mode = { kind: 'sim', grade, cw };
    await this.applyMode();
  }

  async pause(): Promise<void> {
    if (this.canControl) await this.command(cmdStop(true));
  }

  async resume(): Promise<void> {
    if (this.canControl) {
      await this.command(cmdStart());
      await this.applyMode();
    }
  }

  private applying?: Promise<void>;
  private changed = false;

  /**
   * 0.23.8 : une seule consigne en route ; les suivantes ne s'empilent plus (la file prenait un retard
   * croissant et le home trainer semblait ne plus réagir), seule la dernière est envoyée ensuite.
   */
  private applyMode(): Promise<void> {
    if (this.applying) {
      this.changed = true;
      return this.applying;
    }
    this.applying = (async () => {
      do {
        this.changed = false;
        try {
          await this.sendMode();
        } catch (e) {
          // Une consigne plus récente attend : on l'envoie quand même.
          if (!this.changed) throw e;
        }
      } while (this.changed);
    })().finally(() => {
      this.applying = undefined;
    });
    return this.applying;
  }

  private async sendMode(): Promise<void> {
    if (!this.cp) return;
    const m = this.mode;
    const cmd = m.kind === 'erg' ? cmdTargetPower(m.watts, this.powerRange) : m.kind === 'sim' ? cmdSimulation(m.grade, { cw: m.cw }) : undefined;
    if (!cmd) return;
    // 0.23.5 : le home trainer peut retirer le contrôle en route ; la résistance restait alors
    // bloquée et les vitesses ne faisaient plus rien. On le reprend et on renvoie la commande.
    if ((await this.command(cmd)) !== 5) return;
    log('FTMS : contrôle perdu, reprise');
    await this.command(cmdRequestControl());
    await this.command(cmdStart());
    await this.command(cmd);
  }
}

export class HeartRateMonitor extends BleLink {
  constructor() {
    super(
      'Cardio',
      [{ filters: [{ services: [0x180d] }] }, { acceptAllDevices: true, optionalServices: [0x180d] }],
      async (server) => {
        const s = await server.getPrimaryService(0x180d);
        const c = await s.getCharacteristic(0x2a37);
        c.addEventListener('characteristicvaluechanged', (e) => {
          const dv = (e.target as BluetoothRemoteGATTCharacteristic).value!;
          const bpm = parseHeartRate(dv);
          if (bpm) live.update({ heartRate: bpm }, live.source || 'cardio');
        });
        await c.startNotifications();
      },
    );
  }
}

/**
 * Capteur de cadence séparé (pédale ou manivelle) : service Vitesse et cadence (0x1816) ou
 * Puissance (0x1818, pédales à capteur ; seule la cadence est utilisée, la puissance reste
 * celle du home trainer).
 */
export class CadenceSensor extends BleLink {
  private prev?: CrankRevs;
  private lastRev = 0;
  private wheelMode?: boolean = undefined;

  constructor() {
    super(
      'Cadence',
      [
        // D'abord sans les home trainers (exclusionFilters, si le navigateur le gère).
        { filters: [{ services: [0x1816] }, { services: [0x1818] }], exclusionFilters: [{ services: [0x1826] }], optionalServices: [0x1816, 0x1818, 0x1826] } as RequestDeviceOptions,
        { filters: [{ services: [0x1816] }, { services: [0x1818] }], optionalServices: [0x1816, 0x1818, 0x1826] },
        { filters: [{ services: [0x1816] }] },
      ],
      async (server) => {
        this.prev = undefined;
        this.wheelMode = undefined;
        let step = 'service cadence';
        try {
          // Directement le service cadence, sans autre demande : ce capteur décroche si on
          // l'interroge davantage pendant la préparation (comme avant la 0.4.0, où il marchait).
          let service: BluetoothRemoteGATTService;
          let parse: (dv: DataView) => CrankRevs | undefined;
          // Ne pas relire service.uuid : Bluefy ne le donne pas toujours sous la forme longue.
          let csc = true;
          try {
            service = await server.getPrimaryService(0x1816);
            parse = parseCscCrank;
          } catch {
            step = 'service puissance';
            csc = false;
            service = await server.getPrimaryService(0x1818);
            parse = parsePowerCrank;
            // Puissance sans CSC : ce peut être un home trainer (FTMS), à laisser à l'onglet Home trainer.
            step = 'vérification home trainer';
            const ftms = await server.getPrimaryService(0x1826).then(() => true, () => false);
            if (ftms) throw new WrongDeviceError('cet appareil est un home trainer, pas un capteur de cadence : connectez-le dans « Home trainer » (sa cadence est déjà utilisée).');
          }
          step = 'caractéristique';
          let c: BluetoothRemoteGATTCharacteristic;
          try {
            c = await service.getCharacteristic(csc ? 0x2a5b : 0x2a63);
          } catch (e) {
            log(`Cadence : caractéristique ${csc ? '2a5b' : '2a63'} absente (${describeError(e)}), essai de l'autre`);
            csc = !csc;
            parse = csc ? parseCscCrank : parsePowerCrank;
            c = await service.getCharacteristic(csc ? 0x2a5b : 0x2a63);
          }
          c.addEventListener('characteristicvaluechanged', (e) => {
            const cur = parse((e.target as BluetoothRemoteGATTCharacteristic).value!);
            if (!cur) return;
            if (cur.wheel !== this.wheelMode) {
              this.wheelMode = cur.wheel;
              this.prev = undefined;
              log(cur.wheel ? 'Cadence : capteur en mode vitesse (roue) : ses tours sont pris comme tours de pédalier' : 'Cadence : capteur en mode cadence');
            }
            const rpm = this.prev ? crankCadence(this.prev, cur) : undefined;
            this.prev = cur;
            if (rpm === undefined) return;
            this.lastRev = performance.now();
            live.update({ cadenceRpm: Math.round(rpm) }, live.source || 'cadence');
          });
          step = 'notifications';
          await c.startNotifications();
          log(`Cadence : capteur ${csc ? 'vitesse/cadence' : 'de puissance (pédale)'} prêt`);
        } catch (e) {
          if (e instanceof WrongDeviceError) throw e;
          throw new Error(`étape « ${step} » : ${describeError(e)}`);
        }
      },
    );
    this.secondary = true;
    this.onChange(() => {
      live.cadenceSensor = this.state === 'connected';
    });
    // Sans nouveau tour pendant 3 s : on ne pédale plus.
    window.setInterval(() => {
      if (live.cadenceSensor && live.cadenceRpm > 0 && performance.now() - this.lastRev > 3000) live.update({ cadenceRpm: 0 }, live.source || 'cadence');
    }, 1000);
  }
}
