// SPDX-License-Identifier: AGPL-3.0-or-later
import * as THREE from 'three';

/** Formats compacts des sommets (0.22.10) : demi-flottants pour les couleurs et petites uv,
 *  octets signés normalisés pour les normales (au lieu de 4 octets par composante). */
export function halfAttr(a: ArrayLike<number>, size: number): THREE.BufferAttribute {
  const u = new Uint16Array(a.length);
  for (let i = 0; i < a.length; i++) u[i] = THREE.DataUtils.toHalfFloat(a[i]);
  return new THREE.Float16BufferAttribute(u, size);
}

export function normalAttr(a: ArrayLike<number>): THREE.BufferAttribute {
  const b = new Int8Array(a.length);
  for (let i = 0; i < a.length; i++) b[i] = Math.round(Math.max(-1, Math.min(1, a[i])) * 127);
  return new THREE.BufferAttribute(b, 3, true);
}
