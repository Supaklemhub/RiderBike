import { afterEach, describe, expect, it, vi } from 'vitest';

afterEach(() => vi.unstubAllGlobals());

describe('envoi vers Intervals.icu', () => {
  it('poste le .fit en multipart avec la clé et un identifiant externe', async () => {
    const store = new Map([['riderbike.intervals', JSON.stringify({ apiKey: 'cle', athleteId: '0' })]]);
    vi.stubGlobal('localStorage', { getItem: (k: string) => store.get(k) ?? null, setItem: () => {} });
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal('fetch', async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ id: 'i42' }), { status: 201 });
    });
    const { uploadActivity } = await import('../src/net/intervals');
    const id = await uploadActivity(new Uint8Array([1, 2, 3]), 'RiderBike - Sortie', 'riderbike-abc');
    expect(id).toBe('i42');
    expect(calls[0].url).toBe('https://intervals.icu/api/v1/athlete/0/activities?name=RiderBike%20-%20Sortie&external_id=riderbike-abc');
    expect(calls[0].init.method).toBe('POST');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Basic ${btoa('API_KEY:cle')}`);
    const f = (calls[0].init.body as FormData).get('file') as File;
    expect(f.name).toBe('riderbike-abc.fit');
    expect(f.size).toBe(3);
  });
  it('rend une erreur lisible si refusé', async () => {
    vi.stubGlobal('localStorage', { getItem: () => JSON.stringify({ apiKey: 'x' }), setItem: () => {} });
    vi.stubGlobal('fetch', async () => new Response('nope', { status: 401 }));
    const { uploadActivity } = await import('../src/net/intervals');
    await expect(uploadActivity(new Uint8Array(1), 'a', 'b')).rejects.toThrow(/refuse la clé/);
  });
});
