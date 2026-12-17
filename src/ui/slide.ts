/**
 * Transitions glissées entre les pages et les catégories (0.8.34) : `arm(de, vers)` retient le sens
 * (position de l'onglet quitté et de l'onglet ouvert) ; le prochain `apply(el)` fait entrer la
 * vue par la droite ou par la gauche, ses blocs l'un après l'autre (CSS `.slide-in`). Les rendus
 * suivants (mise à jour des chiffres, réglages) ne rejouent rien.
 */
export function slider(): { arm(from: number, to: number): void; apply<T extends HTMLElement>(el: T): T; armed(): boolean } {
  let dir = 0;
  let on = false;
  return {
    arm(from, to) {
      if (from === to) return;
      dir = from < 0 || to < 0 ? 0 : Math.sign(to - from);
      on = true;
    },
    apply(el) {
      if (!on) return el;
      on = false;
      el.classList.add('slide-in');
      el.style.setProperty('--sd', String(dir));
      return el;
    },
    armed: () => on,
  };
}
