import { describe, expect, it } from 'vitest';
import { lateralSpeed, steerAngle, steerState, stepLane } from '../src/app/steer';

describe('guidon gyroscopique (0.8.59)', () => {
  it('état analogique ↔ angle', () => {
    expect(steerAngle(128)).toBe(0);
    expect(steerAngle(steerState(15))).toBeCloseTo(15, 5);
    expect(steerAngle(steerState(-20))).toBeCloseTo(-20, 5);
    expect(steerState(90)).toBe(255);
    expect(steerState(-90)).toBe(2);
  });
  it('zone morte, sens, plafond selon la vitesse', () => {
    expect(lateralSpeed(2, 8)).toBe(0);
    expect(lateralSpeed(25, 8)).toBeCloseTo(2, 5);
    expect(lateralSpeed(-25, 8)).toBeCloseTo(-2, 5);
    expect(lateralSpeed(40, 2)).toBeCloseTo(0.5, 5);
    expect(lateralSpeed(25, 0)).toBe(0);
  });
  it('reste sur la chaussée', () => {
    let lane = 1.5;
    for (let i = 0; i < 100; i++) lane = stepLane(lane, 30, 8, 0.1, -2.7, 2.7);
    expect(lane).toBe(2.7);
    for (let i = 0; i < 100; i++) lane = stepLane(lane, -30, 8, 0.1, -2.7, 2.7);
    expect(lane).toBe(-2.7);
  });
});
