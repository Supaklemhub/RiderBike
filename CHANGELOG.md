# Journal des versions — RiderBike

## 0.2.0 — 2026-12-12 (lot 1, première partie : séances)
- Onglet Séance : séances prévues par Cycling Coach, lues dans le calendrier Intervals.icu (7 prochains jours), import de fichiers .zwo / .erg / .mrc, trois séances d'essai, sortie libre.
- Déroulé en ERG : bloc en cours, compte à rebours, cible et puissance 3 s en couleur, bloc suivant, profil de la séance avec curseur, intensité ±5 % (boutons ou télécommande), pause et reprise, bloc suivant, fin de séance.
- Le chrono de la séance n'avance que lorsque vous pédalez.
- Annonces vocales (début de bloc, « 30 secondes », « dernier intervalle ») et bips 3-2-1.
- Sauvegarde automatique toutes les 5 s et à la mise en arrière-plan ; au redémarrage, proposition de reprendre, d'enregistrer ou d'abandonner la sortie interrompue.
- Sorties enregistrées sur l'appareil (historique détaillé en 0.3.0).
- Onglet Réglages : profil (poids, FTP, FC max), annonces vocales, clé API Intervals.icu (gardée sur l'appareil) avec test de connexion et reprise de la FTP.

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
