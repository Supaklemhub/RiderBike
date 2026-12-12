# Lot 0 — rapport de levée des risques

État au 2026-12-12. À compléter avec les tests sur le téléphone puis sur l'iPad 9 (Bluefy).

| Risque | Comment le tester | Résultat |
|---|---|---|
| Zwift Click v2 → MyWhoosh (RiderBike Control) | appli Android 0.1.1, changer de vitesse dans MyWhoosh | Click droit reçu ✓, lien MyWhoosh établi ✓, changement de vitesse **à confirmer** |
| Tenue 30 min écran éteint (RiderBike Control) | sortie de 30 min, téléphone verrouillé | à tester |
| Home trainer D100 en FTMS | Capteurs → Home trainer → Connecter, puis ERG 150 W et pente 5 % | à tester |
| Télécommande vers RiderBike (OpenBikeControl) | Capteurs → Télécommande, appuyer sur + / − | à tester |
| Plein écran dans Bluefy | Tests iPad → Tester le plein écran ; puis ajout à l'écran d'accueil | à tester |
| Anti-veille | Tests iPad → Activer, attendre au-delà du verrouillage auto | à tester |
| Stockage persistant | Tests iPad → Demander ; revenir quelques jours plus tard | à tester |
| Fluidité 3D sur iPad 9 | Scène 3D, qualités basse / moyenne / haute, noter les i/s | à tester |

## Plan B plein écran
Si ni l'API plein écran ni l'ajout à l'écran d'accueil ne masquent la barre de Bluefy :
1. adapter la mise en page à la hauteur réellement visible (déjà en place : marges de sécurité et `visualViewport`) ;
2. option lourde : emballer RiderBike dans une appli iOS Capacitor installée avec SideStore (Bluetooth natif, plein écran garanti, mais réinstallation tous les 7 jours avec un compte Apple gratuit).
