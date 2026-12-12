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
export class BleLink {
  device?: BluetoothDevice;
  server?: BluetoothRemoteGATTServer;
  state: LinkState = 'off';
  reconnects = 0;
  private wanted = false;
  private retryTimer?: number;
  private listeners = new Set<() => void>();

  constructor(
    readonly name: string,
    /** Options de recherche, de la plus précise à la plus large (repli si le navigateur refuse). */
    private readonly options: RequestDeviceOptions | RequestDeviceOptions[],
    /** Prépare l'appareil après chaque (re)connexion : notifications, commandes. */
    private readonly setup: (server: BluetoothRemoteGATTServer) => Promise<void>,
  ) {}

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
    this.set('searching');
    const attempts = Array.isArray(this.options) ? this.options : [this.options];
    let device: BluetoothDevice | undefined;
    for (let i = 0; i < attempts.length && !device; i++) {
      const t0 = performance.now();
      try {
        device = await navigator.bluetooth.requestDevice(attempts[i]);
      } catch (e) {
        const quick = performance.now() - t0 < 700;
        log(`${this.name} : recherche ${i + 1}/${attempts.length} refusée (${describeError(e)}${quick ? ', immédiat' : ''})`);
        // Un refus immédiat vient du navigateur (options non gérées) : on essaie plus large.
        // Un refus après un délai vient de l'utilisateur (liste fermée) : on s'arrête.
        if (!quick) break;
      }
    }
    if (!device) {
      this.set(this.server?.connected ? 'connected' : 'off');
      return;
    }
    if (this.device && this.device !== device) await this.disconnect();
    this.device = device;
    device.addEventListener('gattserverdisconnected', this.onDisconnected);
    log(`${this.name} : appareil choisi « ${device.name ?? device.id} »`);
    this.wanted = true;
    await this.connect();
  }

  private onDisconnected = () => {
    if (!this.wanted) return;
    this.reconnects++;
    log(`${this.name} : connexion perdue, reconnexion automatique`);
    this.set('lost');
    this.scheduleRetry(1000);
  };

  private scheduleRetry(delay: number): void {
    window.clearTimeout(this.retryTimer);
    this.retryTimer = window.setTimeout(() => void this.connect(delay), delay);
  }

  private async connect(previousDelay = 0): Promise<void> {
    if (!this.device?.gatt || !this.wanted) return;
    this.set(this.state === 'lost' ? 'lost' : 'connecting');
    try {
      const server = await this.device.gatt.connect();
      this.server = server;
      await this.setup(server);
      this.set('connected');
      log(`${this.name} : connecté`);
    } catch (e) {
      log(`${this.name} : échec de connexion (${describeError(e)})`);
      if (this.device.gatt.connected) this.device.gatt.disconnect();
      if (this.wanted) {
        this.set('lost');
        this.scheduleRetry(Math.min(10000, Math.max(1000, previousDelay * 2)));
      }
    }
  }

  async disconnect(): Promise<void> {
    this.wanted = false;
    window.clearTimeout(this.retryTimer);
    if (this.device?.gatt?.connected) this.device.gatt.disconnect();
    this.server = undefined;
    this.set('off');
  }
}
