// @ts-ignore -- module Node, utilisé seulement par les tests
import { readFileSync } from 'node:fs';
import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { Avatar, parseAvatar } from '../src/scene/avatar';

describe('cycliste MakeHuman', () => {
  const buf = readFileSync(new URL('../public/avatar/cycliste.bin', import.meta.url));
  const data = parseAvatar(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const bike = { hip: new THREE.Vector3(0, 1.02, -0.235), hood: new THREE.Vector3(0.212, 0.9, 0.57), bb: new THREE.Vector3(0, 0.28, -0.06), crank: 0.1725, pedalX: 0.118, bottle: new THREE.Vector3(0, 0.6, 0.2) };

  it('lit le fichier (sommets, triangles, os)', () => {
    expect(data.header.vertices).toBeGreaterThan(10000);
    expect(data.header.bones.length).toBeGreaterThan(40);
    expect(data.geometry.index!.count).toBe(data.header.triangles * 3);
  });

  it('pied sur la pédale sur tout le tour, sans valeur aberrante', () => {
    const av = new Avatar(data, new THREE.MeshBasicMaterial(), bike);
    const foot = av.mesh.skeleton.bones.find((b) => b.name === 'foot.L')!;
    for (let k = 0; k < 12; k++) {
      const a = (k / 12) * Math.PI * 2;
      av.pose(a);
      av.mesh.updateMatrixWorld(true);
      for (const b of av.mesh.skeleton.bones) expect(Number.isFinite(b.quaternion.x + b.quaternion.w)).toBe(true);
      const ankle = foot.getWorldPosition(new THREE.Vector3());
      const pedal = new THREE.Vector3(bike.pedalX, bike.bb.y - Math.sin(a) * bike.crank + 0.03, bike.bb.z + Math.cos(a) * bike.crank);
      expect(Math.abs(ankle.distanceTo(pedal) - av.footLen)).toBeLessThan(0.03);
    }
  });

  it('gestes (regard, gorgée) sans valeur aberrante', () => {
    const av = new Avatar(data, new THREE.MeshBasicMaterial(), bike);
    for (let k = 0; k <= 20; k++) {
      av.act.drink = k / 20;
      av.act.yaw = Math.sin(k) * 0.4;
      av.act.pitch = Math.cos(k) * 0.2;
      av.pose(k * 0.7);
      for (const b of av.mesh.skeleton.bones) expect(Number.isFinite(b.quaternion.x + b.quaternion.w)).toBe(true);
      expect(Number.isFinite(av.handR.x + av.mouth.y)).toBe(true);
    }
  });
});
