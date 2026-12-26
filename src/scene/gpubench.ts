// RiderBike — mesure graphique (0.23.3) : la même image est dessinée plusieurs fois de suite, avec
// puis sans un poste (sol, feuillage…), et chaque rendu est attendu (lecture d'un pixel). La
// différence donne le coût réel du poste sur l'appareil, sans outil de profilage (iPad, Bluefy).
// SPDX-License-Identifier: AGPL-3.0-or-later

import type * as THREE from 'three';

export interface BenchCase {
  label: string;
  /** Applique la variante et rend la fonction qui remet tout en place. */
  apply: () => () => void;
}

export const median = (v: number[]): number => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)]! : 0;
};

const ms = (x: number) => x.toFixed(1).replace('.', ',');

/** Ligne du Journal : image complète, puis gain de chaque variante (jamais négatif). */
export function benchLine(full: number, gains: [string, number][], head: string): string {
  const list = [...gains].sort((a, b) => b[1] - a[1]).map(([l, g]) => `${l} ${ms(Math.max(0, g))}`);
  return `Mesure graphique (${head}) : image ${ms(full)} ms · gain sans : ${list.join(' · ')}`;
}

/** Trois tours entrelacés (chauffe de l'appareil répartie), médiane par variante. */
export function benchGpu(renderer: THREE.WebGLRenderer, draw: () => void, cases: BenchCase[], head: string): string {
  const gl = renderer.getContext();
  const px = new Uint8Array(4);
  const frame = () => {
    draw();
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
  };
  const time = () => {
    frame(); // première image de la variante hors mesure
    const t = performance.now();
    for (let i = 0; i < 6; i++) frame();
    return (performance.now() - t) / 6;
  };
  const full: number[] = [];
  const got = cases.map(() => [] as number[]);
  for (let round = 0; round < 3; round++) {
    full.push(time());
    cases.forEach((c, i) => {
      const undo = c.apply();
      try {
        got[i]!.push(time());
      } finally {
        undo();
      }
    });
  }
  frame();
  const base = median(full);
  return benchLine(base, cases.map((c, i) => [c.label, base - median(got[i]!)]), head);
}
