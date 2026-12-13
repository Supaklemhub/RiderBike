// RiderBike — connexion Web Bluetooth avec reconnexion automatique.
// SPDX-License-Identifier: AGPL-3.0-or-later

import { log } from './log';

export type LinkState = 'off' | 'searching' | 'connecting' | 'connected' | 'lost';

export const STATE_LABEL: Record<LinkState, string> = {
  off: 'non connecté',
  searching: 'recherche…',
  connecting: 'connexion…',
  connected: 'connecté',
  lost: 'perdu, reconnexion…',
};

/** Texte lisible pour une erreur Web Bluetooth (certains navigateurs rejettent sans message). */
export function describeError(e: unknown): string {
  if (e instanceof Error) return `${e.name}: ${e.message || 'sans message'}`;
  if (e && typeof e === 'object') {
    const o = e as { name?: unknown; message?: unknown };
    if (o.name || o.message) return `${String(o.name ?? '')}: ${String(o.message ?? '')}`;
    try {
      return JSON.stringify(e);
    } catch {
      /* rien */
    }
  }
  return String(e);
}

export function bluetoothAvailable(): boolean {
  return typeof navigator !== 'undefined' && 'bluetooth' in navigator && !!navigator.bluetooth;
}

/**
 * Un appareil Bluetooth : choisi une fois par l'utilisateur (geste obligatoire),
 * puis reconnecté automatiquement s'il décroche.
 */
/** Levée par une préparation quand l'appareil choisi n'est pas du bon type : pas de nouvel essai. */
export class WrongDeviceError extends Error {}

export class BleLink {
  device?: BluetoothDevice;
  server?: BluetoothRemoteGATTServer;
  state: LinkState = 'off';
  reconnects = 0;
  private wanted = false;
  private retryTimer?: number;
  private listeners = new Set<() => void>();
  /** Reconnexion au lancement : on abandonne au bout de ce délai (appareil éteint). */
  private restoreUntil = 0;
  /** Coupures rapprochées (moins de 20 s après la connexion) : au-delà de 5, on arrête. */
  private flaps = 0;
  private connectedAt = 0;
  /** Tous les liens, pour qu'un même appareil ne soit pas pris deux fois (ex. home trainer pris comme capteur de cadence). */
  static readonly all: BleLink[] = [];
  /** Message à afficher sous l'état (instable, déjà utilisé…). */
  note = '';
  /**
   * Lien secondaire (capteur de cadence) : cède toujours l'appareil aux autres liens. Un appareil
   * mémorisé ou utilisé par un autre lien (ex. le home trainer) lui est refusé.
   */
  protected secondary = false;
  /** Échecs de connexion d'affilée : au-delà de MAX_FAILS, on arrête de réessayer. */
  private fails = 0;
  /** Incrémenté à chaque déconnexion demandée : une connexion en cours devenue obsolète s'annule. */
  private gen = 0;
  static readonly MAX_FAILS = 6;

  constructor(
    readonly name: string,
    /** Options de recherche, de la plus précise à la plus large (repli si le navigateur refuse). */
    private readonly options: RequestDeviceOptions | RequestDeviceOptions[],
    /** Prépare l'appareil après chaque (re)connexion : notifications, commandes. */
    private readonly setup: (server: BluetoothRemoteGATTServer) => Promise<void>,
  ) {
    BleLink.all.push(this);
  }

  /** Autre lien qui a mémorisé cet appareil. */
  private storedBy(id: string): BleLink | undefined {
    return BleLink.all.find((l) => l !== this && localStorage.getItem(l.storeKey) === id);
  }

  /** Autre lien qui utilise déjà cet appareil. */
  private ownerOf(id: string): BleLink | undefined {
    return BleLink.all.find((l) => l !== this && l.device?.id === id && (l.wanted || l.state === 'connected'));
  }

  onChange(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  protected set(state: LinkState): void {
    this.state = state;
    for (const fn of this.listeners) fn();
  }

  get deviceName(): string {
    return this.device?.name ?? '';
  }

  /** À appeler depuis un clic. */
  async choose(): Promise<void> {
    if (!bluetoothAvailable()) throw new Error('Web Bluetooth indisponible dans ce navigateur');
    if (!this.server?.connected && (this.wanted || this.device)) {
      // Une reconnexion en attente peut empêcher la liste de s'ouvrir (Bluefy) : on l'annule,
      // sans rien attendre (requestDevice doit partir tout de suite après le geste).
      this.gen++;
      this.releaseQueue?.();
      this.wanted = false;
      this.restoreUntil = 0;
      window.clearTimeout(this.retryTimer);
      if (this.device && !this.ownerOf(this.device.id)) this.device.gatt?.disconnect();
    }
    this.set('searching');
    const attempts = Array.isArray(this.options) ? this.options : [this.options];
    let device: BluetoothDevice | undefined;
    let refused = '';
    for (let i = 0; i < attempts.length && !device; i++) {
      const t0 = performance.now();
      try {
        device = await navigator.bluetooth.requestDevice(attempts[i]);
      } catch (e) {
        const quick = performance.now() - t0 < 700;
        refused = quick ? describeError(e) : '';
        log(`${this.name} : recherche ${i + 1}/${attempts.length} refusée (${describeError(e)}${quick ? ', immédiat' : ''})`);
        // Un refus immédiat vient du navigateur (options non gérées) : on essaie plus large.
        // Un refus après un délai vient de l'utilisateur (liste fermée) : on s'arrête.
        if (!quick) break;
      }
    }
    if (!device) {
      // Tout refusé sans que la liste s'ouvre : on l'affiche (sinon le bouton semble ne rien faire).
      this.note = refused ? `La recherche Bluetooth n'a pas pu s'ouvrir (${refused}). Réessayez ; sinon fermez et rouvrez Bluefy.` : this.note;
      if (refused) log(`${this.name} : ${this.note}`);
      this.set(this.server?.connected ? 'connected' : 'off');
      return;
    }
    let other = this.ownerOf(device.id) ?? (this.secondary ? this.storedBy(device.id) : undefined);
    if (other && other.secondary && !this.secondary) {
      // Le home trainer reprend son appareil au capteur de cadence qui l'avait pris.
      log(`${this.name} : « ${device.name ?? device.id} » libéré par ${other.name}`);
      other.note = `« ${device.name ?? device.id} » est le ${this.name} : choisissez votre capteur de cadence.`;
      await other.disconnect(true);
      other = undefined;
    }
    if (other) {
      this.note = `« ${device.name ?? device.id} » est déjà utilisé comme ${other.name} : choisissez un autre appareil.`;
      log(`${this.name} : ${this.note}`);
      this.set(this.server?.connected ? 'connected' : 'off');
      return;
    }
    if (this.device && this.device !== device) await this.disconnect();
    this.note = '';
    this.flaps = 0;
    this.fails = 0;
    this.device = device;
    device.addEventListener('gattserverdisconnected', this.onDisconnected);
    log(`${this.name} : appareil choisi « ${device.name ?? device.id} »`);
    try {
      localStorage.setItem(this.storeKey, device.id);
    } catch {
      /* stockage indisponible */
    }
    this.wanted = true;
    this.restoreUntil = 0;
    await this.connect();
  }

  private get storeKey(): string {
    return `riderbike.ble.${this.name}`;
  }

  /**
   * Au lancement : reprend l'appareil choisi lors d'une séance précédente, sans geste
   * (navigator.bluetooth.getDevices, selon le navigateur). Rend false si impossible.
   */
  async restore(): Promise<boolean> {
    const id = localStorage.getItem(this.storeKey);
    if (!id || !bluetoothAvailable() || this.wanted) return false;
    const bt = navigator.bluetooth as Bluetooth & { getDevices?: () => Promise<BluetoothDevice[]> };
    if (typeof bt.getDevices !== 'function') {
      log(`${this.name} : reconnexion automatique non gérée par ce navigateur (getDevices absent)`);
      return false;
    }
    let devices: BluetoothDevice[] = [];
    try {
      devices = await bt.getDevices();
    } catch (e) {
      log(`${this.name} : getDevices refusé (${describeError(e)})`);
      return false;
    }
    const device = devices.find((d) => d.id === id);
    if (device && this.secondary && this.storedBy(device.id)) {
      log(`${this.name} : appareil mémorisé = ${this.storedBy(device.id)!.name}, oublié`);
      this.note = `« ${device.name ?? device.id} » est le ${this.storedBy(device.id)!.name} : choisissez votre capteur de cadence.`;
      this.forget();
      return false;
    }
    if (device && this.ownerOf(device.id)) {
      log(`${this.name} : appareil mémorisé déjà utilisé par ${this.ownerOf(device.id)!.name}, ignoré`);
      this.forget();
      return false;
    }
    if (!device) {
      log(`${this.name} : appareil mémorisé non autorisé par le navigateur (${devices.length} autorisé(s))`);
      return false;
    }
    this.device = device;
    device.addEventListener('gattserverdisconnected', this.onDisconnected);
    log(`${this.name} : reprise de « ${device.name ?? device.id} »`);
    this.wanted = true;
    // Appareil éteint : on réessaie pendant 10 minutes, puis on s'arrête.
    this.restoreUntil = Date.now() + 10 * 60_000;
    await this.connect();
    return true;
  }

  /**
   * Reconnecte l'appareil connu (déjà choisi pendant cette visite, ou mémorisé) sans
   * nouvelle recherche. Rend false s'il n'y a rien à reconnecter.
   */
  async reconnect(): Promise<boolean> {
    if (this.state === 'connected') return true;
    if (this.device?.gatt) {
      window.clearTimeout(this.retryTimer);
      this.wanted = true;
      this.flaps = 0;
      this.fails = 0;
      this.note = '';
      this.restoreUntil = Date.now() + 10 * 60_000;
      log(`${this.name} : reconnexion demandée`);
      await this.connect();
      return true;
    }
    return this.restore();
  }

  /** Oublie l'appareil mémorisé (déconnexion demandée par l'utilisateur). */
  forget(): void {
    localStorage.removeItem(this.storeKey);
  }

  private onDisconnected = () => {
    // Pendant une connexion, c'est connectNow qui gère l'échec (et c'est souvent nous qui coupons) :
    // ne pas compter une coupure de plus ni lancer un second essai.
    if (!this.wanted || this.connecting) return;
    if (this.selfCut) {
      // Coupure faite par l'appli après un échec de préparation : déjà traitée.
      this.selfCut = false;
      return;
    }
    this.reconnects++;
    // Coupure juste après la connexion, ou pendant la préparation : coupure rapide.
    const held = this.connectedAt ? Math.round((performance.now() - this.connectedAt) / 1000) : 0;
    const quick = this.connectedAt === 0 || held < 20;
    const cut = `coupure ${this.connectedAt ? `après ${held} s de connexion` : 'pendant la préparation'}`;
    log(`${this.name} : ${cut}`);
    this.note = `Dernière ${cut}.`;
    this.connectedAt = 0;
    this.flaps = quick ? this.flaps + 1 : 0;
    if (this.flaps >= 5) {
      // Connexion qui tombe aussitôt établie, en boucle : on arrête pour ne pas gêner les autres appareils.
      this.wanted = false;
      this.note = 'Connexion instable (coupée 5 fois de suite) : reconnexion arrêtée. Rapprochez l’appareil ou réveillez-le, puis « Reconnecter ».';
      log(`${this.name} : ${this.note}`);
      this.set('off');
      return;
    }
    log(`${this.name} : connexion perdue, reconnexion automatique${quick ? ` (coupure rapide ${this.flaps}/5)` : ''}`);
    this.set('lost');
    // Attente croissante si les coupures se répètent.
    this.scheduleRetry(1000 * 2 ** this.flaps);
  };

  private scheduleRetry(delay: number): void {
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => void this.connect(delay), delay);
  }

  /** File commune : une seule connexion (connect + préparation) à la fois, l'iPad gère mal les connexions simultanées. */
  private static queue: Promise<void> = Promise.resolve();
  private releaseQueue?: () => void;

  private async connect(previousDelay = 0): Promise<void> {
    if (!this.device?.gatt || !this.wanted) return;
    this.set(this.state === 'lost' ? 'lost' : 'connecting');
    const prev = BleLink.queue;
    let release!: () => void;
    BleLink.queue = new Promise<void>((r) => (release = r));
    // Une connexion annulée (déconnexion, nouvelle recherche) libère la file aussitôt.
    this.releaseQueue = release;
    // Au plus 15 s d'attente : une connexion bloquée ne doit pas arrêter les autres.
    let timer = 0;
    await Promise.race([prev, new Promise<void>((r) => (timer = window.setTimeout(r, 15_000)))]);
    window.clearTimeout(timer);
    try {
      await this.connectNow(previousDelay);
    } finally {
      release();
    }
  }

  private connecting = false;
  private selfCut = false;

  private async connectNow(previousDelay: number): Promise<void> {
    if (!this.device?.gatt || !this.wanted) return;
    this.connecting = true;
    this.selfCut = false;
    try {
      await this.connectInner(previousDelay);
    } finally {
      this.connecting = false;
    }
  }

  private async connectInner(previousDelay: number): Promise<void> {
    if (!this.device?.gatt || !this.wanted) return;
    const gen = this.gen;
    const stale = () => gen !== this.gen || !this.wanted;
    this.set(this.state === 'lost' ? 'lost' : 'connecting');
    try {
      const server = await this.device.gatt.connect();
      if (stale()) throw new Error('annulé');
      this.server = server;
      await this.setup(server);
      if (stale()) throw new Error('annulé');
      this.fails = 0;
      this.selfCut = false;
      this.set('connected');
      this.connectedAt = performance.now();
      this.restoreUntil = 0;
      this.note = '';
      log(`${this.name} : connecté`);
    } catch (e) {
      if (stale()) {
        // Déconnexion demandée pendant la connexion : on n'insiste pas.
        if (this.device?.gatt?.connected && !this.ownerOf(this.device.id)) this.device.gatt.disconnect();
        return;
      }
      log(`${this.name} : échec de connexion (${describeError(e)})`);
      this.note = `Dernier échec : ${describeError(e)}`;
      this.connectedAt = 0;
      // Ne pas couper la liaison si un autre lien utilise le même appareil.
      if (this.device.gatt.connected && !this.ownerOf(this.device.id)) {
        this.selfCut = true;
        this.device.gatt.disconnect();
      }
      if (e instanceof WrongDeviceError) {
        this.note = e.message;
        this.wanted = false;
        this.forget();
        this.set('off');
        return;
      }
      if (this.restoreUntil && !(e instanceof Error) && this.fails >= 1) {
        // Bluefy : un appareil repris au lancement (getDevices) échoue d'office (erreur « 2 ») ;
        // inutile d'insister, il faut le rechoisir.
        log(`${this.name} : reprise automatique impossible, à reconnecter à la main`);
        this.wanted = false;
        this.restoreUntil = 0;
        this.note = 'Reprise automatique impossible : touchez « Connecter » et choisissez l’appareil.';
        this.set('off');
        return;
      }
      if (this.restoreUntil && Date.now() > this.restoreUntil) {
        log(`${this.name} : appareil introuvable, reconnexion abandonnée`);
        this.wanted = false;
        this.restoreUntil = 0;
        this.set('off');
        return;
      }
      this.fails++;
      if (this.fails >= BleLink.MAX_FAILS) {
        this.wanted = false;
        this.note = `Échec de connexion ${this.fails} fois de suite : arrêté. Vérifiez que l’appareil est allumé et libre, puis « Reconnecter ».`;
        log(`${this.name} : ${this.note}`);
        this.set('off');
        return;
      }
      if (this.wanted) {
        this.set('lost');
        this.scheduleRetry(Math.min(10000, Math.max(1000, previousDelay * 2)));
      }
    }
  }

  async disconnect(forget = false): Promise<void> {
    if (forget) this.forget();
    this.gen++;
    this.releaseQueue?.();
    this.wanted = false;
    this.restoreUntil = 0;
    window.clearTimeout(this.retryTimer);
    if (this.device?.gatt?.connected && !this.ownerOf(this.device.id)) this.device.gatt.disconnect();
    this.server = undefined;
    this.connectedAt = 0;
    this.set('off');
  }
}
