import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** Faux appareil Bluetooth : connexion réussie ou non, déconnexions simulées. */
class FakeDevice extends EventTarget {
  connectOk = true;
  connected = false;
  connects = 0;
  pending: (() => void) | null = null;
  delay = false;
  gatt = {
    connected: false,
    connect: () => {
      this.connects++;
      const done = (ok: boolean, res: (v: unknown) => void, rej: (e: unknown) => void) => {
        if (ok) {
          this.gatt.connected = true;
          res(this.gatt);
        } else rej(new Error('GATT error'));
      };
      return new Promise((res, rej) => {
        if (this.delay) this.pending = () => done(this.connectOk, res, rej);
        else done(this.connectOk, res, rej);
      });
    },
    disconnect: () => {
      this.gatt.connected = false;
    },
  };
  constructor(readonly id: string, readonly name: string) {
    super();
  }
}

const store = new Map<string, string>();
let devices: FakeDevice[] = [];
let picked: FakeDevice | null = null;

beforeEach(() => {
  vi.useFakeTimers();
  store.clear();
  devices = [];
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('navigator', {
    bluetooth: {
      requestDevice: async () => picked,
      getDevices: async () => devices,
    },
  });
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function links() {
  vi.resetModules();
  const { BleLink } = await import('../src/ble/link');
  class Cad extends BleLink {
    constructor() {
      super('Cadence', { acceptAllDevices: true }, async () => {});
      this.secondary = true;
    }
  }
  const trainer = new BleLink('Home trainer', { acceptAllDevices: true }, async () => {});
  const cad = new Cad();
  return { BleLink, trainer, cad };
}

describe('liens Bluetooth', () => {
  it('arrête de réessayer après plusieurs échecs de connexion', async () => {
    const { cad, BleLink } = await links();
    const d = new FakeDevice('a', 'Capteur');
    d.connectOk = false;
    picked = d;
    await cad.choose();
    for (let i = 0; i < 20; i++) await vi.advanceTimersByTimeAsync(20_000);
    expect(d.connects).toBe(BleLink.MAX_FAILS);
    expect(cad.state).toBe('off');
    expect(cad.note).toMatch(/arrêté/);
  });

  it('« Déconnecter » pendant une connexion en cours : ne se reconnecte pas', async () => {
    const { cad } = await links();
    const d = new FakeDevice('a', 'Capteur');
    d.delay = true;
    picked = d;
    const p = cad.choose();
    await vi.advanceTimersByTimeAsync(10);
    await cad.disconnect(true);
    d.pending?.();
    await p;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(cad.state).toBe('off');
    expect(d.gatt.connected).toBe(false);
    expect(d.connects).toBe(1);
    expect(store.has('riderbike.ble.Cadence')).toBe(false);
  });

  it('coupures en boucle juste après la connexion : arrêt après 5', async () => {
    const { cad } = await links();
    const d = new FakeDevice('a', 'Capteur');
    picked = d;
    await cad.choose();
    for (let i = 0; i < 10; i++) {
      d.gatt.connected = false;
      d.dispatchEvent(new Event('gattserverdisconnected'));
      await vi.advanceTimersByTimeAsync(3_000);
    }
    expect(cad.state).toBe('off');
    expect(d.connects).toBeLessThanOrEqual(6);
  });

  it('au lancement, le capteur de cadence oublie le home trainer mémorisé', async () => {
    const { trainer, cad } = await links();
    const d = new FakeDevice('d100', '21722-113');
    devices = [d];
    store.set('riderbike.ble.Home trainer', 'd100');
    store.set('riderbike.ble.Cadence', 'd100');
    expect(await trainer.restore()).toBe(true);
    expect(await cad.restore()).toBe(false);
    expect(store.has('riderbike.ble.Cadence')).toBe(false);
    expect(trainer.state).toBe('connected');
  });

  it('le home trainer reprend son appareil au capteur de cadence', async () => {
    const { trainer, cad } = await links();
    const d = new FakeDevice('d100', '21722-113');
    picked = d;
    await cad.choose();
    expect(cad.state).toBe('connected');
    await trainer.choose();
    expect(trainer.state).toBe('connected');
    expect(cad.state).toBe('off');
    expect(store.get('riderbike.ble.Home trainer')).toBe('d100');
    expect(store.has('riderbike.ble.Cadence')).toBe(false);
  });

  it('le capteur de cadence refuse l’appareil mémorisé du home trainer', async () => {
    const { trainer, cad } = await links();
    const d = new FakeDevice('d100', '21722-113');
    picked = d;
    await trainer.choose();
    await trainer.disconnect(false);
    await cad.choose();
    expect(cad.state).toBe('off');
    expect(cad.note).toMatch(/déjà utilisé/);
  });
  it('affiche une note quand la recherche est refusée sans s’ouvrir', async () => {
    const { trainer } = await links();
    (navigator.bluetooth as unknown as { requestDevice: () => Promise<never> }).requestDevice = async () => {
      throw new DOMException('refusé', 'SecurityError');
    };
    await trainer.choose();
    expect(trainer.state).toBe('off');
    expect(trainer.note).toMatch(/n'a pas pu s'ouvrir/);
  });

  it('annule une reconnexion en attente avant d’ouvrir la recherche', async () => {
    const { trainer } = await links();
    const old = new FakeDevice('old', 'Ancien');
    old.delay = true;
    picked = old;
    const first = trainer.choose();
    await vi.advanceTimersByTimeAsync(0);
    expect(trainer.state).toBe('connecting');
    const d = new FakeDevice('d', 'D100');
    picked = d;
    await trainer.choose();
    old.pending?.();
    await first;
    expect(trainer.state).toBe('connected');
    expect(trainer.deviceName).toBe('D100');
  });
  it('connecte les appareils l’un après l’autre', async () => {
    const { trainer, cad } = await links();
    const a = new FakeDevice('a', 'D100');
    a.delay = true;
    picked = a;
    const p1 = trainer.choose();
    await vi.advanceTimersByTimeAsync(0);
    const b = new FakeDevice('b', 'Capteur');
    picked = b;
    const p2 = cad.choose();
    await vi.advanceTimersByTimeAsync(0);
    expect(b.connects).toBe(0);
    a.pending?.();
    await p1;
    await p2;
    expect(b.connects).toBe(1);
    expect(cad.state).toBe('connected');
  });
  it('abandonne la reprise au lancement si le navigateur rejette par un code (Bluefy)', async () => {
    const { trainer } = await links();
    const d = new FakeDevice('t', 'D100');
    d.gatt.connect = () => Promise.reject(2);
    devices = [d];
    store.set('riderbike.ble.Home trainer', 't');
    await trainer.restore();
    await vi.advanceTimersByTimeAsync(60_000);
    expect(trainer.state).toBe('off');
    expect(trainer.note).toMatch(/Connecter/);
  });

  it('un échec de préparation ne compte pas une coupure en plus', async () => {
    const { BleLink } = await links();
    let n = 0;
    const l = new BleLink('X', { acceptAllDevices: true }, async () => {
      n++;
      throw new Error('préparation');
    });
    const d = new FakeDevice('x', 'X');
    d.gatt.disconnect = () => {
      d.gatt.connected = false;
      d.dispatchEvent(new Event('gattserverdisconnected'));
    };
    picked = d;
    await l.choose();
    await vi.advanceTimersByTimeAsync(1500);
    expect(n).toBe(2);
    expect(l.reconnects).toBe(0);
  });
});
