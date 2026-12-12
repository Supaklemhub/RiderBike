# Journal des versions — RiderBike

## 0.1.1 — 2026-12-12
- Bluetooth : si le navigateur refuse aussitôt la recherche (cas de Bluefy pour la télécommande), RiderBike réessaie avec des critères plus larges, jusqu'à la liste de tous les appareils.
- Journal : l'erreur exacte du navigateur est notée au lieu de « undefined ».

## 0.1.0 — 2026-12-12 (lot 0 : levée des risques)
- Première version publiée sur GitHub Pages.
- Tableau de bord : puissance, moyenne 3 s, cadence, cardio, vitesse, temps, distance, braquet virtuel.
- Home trainer FTMS (Van Rysel D100) en Web Bluetooth : lecture des données, modes ERG et pente, pause, reconnexion automatique.
- Ceinture cardio et télécommande RiderBike Control (OpenBikeControl en Bluetooth).
- Mode Démo (simulateur sans capteur).
- Page « Tests iPad » : plein écran, anti-veille, stockage persistant.
- Scène 3D de référence (route, ciel, relief, arbres instanciés) avec compteur i/s et mémoire, trois niveaux de qualité, résolution dynamique.
- Appli installable (manifeste PWA, icône) et utilisable hors ligne après une première visite.
