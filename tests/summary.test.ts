import { describe, expect, it } from 'vitest';
import { SEND_STATUS, summaryFrame } from '../src/ble/obc';

describe('summaryFrame', () => {
  it('encode le bilan en 20 octets', () => {
    const f = summaryFrame({ durationS: 3725, distanceM: 30450, avgPower: 182, normalizedPower: 195, kJ: 678, ascentM: 412, tss: 64, avgHr: 141 }, SEND_STATUS.question, 12);
    expect(f.length).toBe(20);
    const d = new DataView(f.buffer);
    expect(f[0]).toBe(0x07);
    expect(f[1] | (f[2] << 8) | (f[3] << 16)).toBe(3725);
    expect(f[4] | (f[5] << 8) | (f[6] << 16)).toBe(30450);
    expect(d.getUint16(7, true)).toBe(182);
    expect(d.getUint16(9, true)).toBe(195);
    expect(d.getUint16(11, true)).toBe(678);
    expect(d.getUint16(13, true)).toBe(412);
    expect(d.getUint16(15, true)).toBe(64);
    expect(f[17]).toBe(141);
    expect(f[18]).toBe(0);
    expect(f[19]).toBe(12);
  });
  it('TSS et FC absents', () => {
    const f = summaryFrame({ durationS: 60, distanceM: 0, avgPower: 0, normalizedPower: 0, kJ: 0, ascentM: 0 }, SEND_STATUS.envoyee, 0);
    expect(new DataView(f.buffer).getUint16(15, true)).toBe(0xffff);
    expect(f[17]).toBe(0);
    expect(f[18]).toBe(2);
  });
});
