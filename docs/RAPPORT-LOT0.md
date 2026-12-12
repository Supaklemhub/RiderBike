# Lot 0 — rapport de levée des risques

État au 2026-12-12. À compléter avec les tests sur le téléphone puis sur l'iPad 9 (Bluefy).

| Risque | Comment le tester | Résultat |
|---|---|---|
| Zwift Click v2 → MyWhoosh (RiderBike Control) | appli Android 0.1.1, changer de vitesse dans MyWhoosh | Click droit reçu ✓, lien MyWhoosh établi ✓, changement de vitesse **à confirmer** |
| Tenue 30 min écran éteint (RiderBike Control) | sortie de 30 min, téléphone verrouillé | à tester |
| Home trainer D100 en FTMS | Capteurs → Home trainer → Connecter, puis ERG 150 W et pente 5 % | à tester |
| Télécommande vers RiderBike (OpenBikeControl) | Capteurs → Télécommande, appuyer sur + / − | 0.1.0 : Bluefy refuse aussitôt la recherche ; **0.1.1 : connecté, boutons reçus ✓** (Click → RiderBike Control → Bluefy) |
| Plein écran dans Bluefy | Tests iPad → Tester le plein écran ; puis ajout à l'écran d'accueil | API plein écran **absente** (Bluefy 3.9.3, iPadOS 18.7), mais **un glissement du doigt sur la barre de Bluefy la masque** ✓ : pas besoin de Capacitor pour l'instant |
| Anti-veille | Tests iPad → Activer, attendre au-delà du verrouillage auto | Wake Lock API acceptée par Bluefy ; tenue dans la durée à confirmer |
| Stockage persistant | Tests iPad → Demander ; revenir quelques jours plus tard | demande **refusée** (false) : prévoir une sauvegarde / export des données ; durée de conservation à mesurer |
| Fluidité 3D sur iPad 9 | Scène 3D, qualités basse / moyenne / haute, noter les i/s | **60 i/s en moyenne** (1200 arbres, ombres 1024, ciel HDRI) ✓ ; haute à mesurer |

## Plan B plein écran
Si ni l'API plein écran ni l'ajout à l'écran d'accueil ne masquent la barre de Bluefy :
1. adapter la mise en page à la hauteur réellement visible (déjà en place : marges de sécurité et `visualViewport`) ;
2. option lourde : emballer RiderBike dans une appli iOS Capacitor installée avec SideStore (Bluetooth natif, plein écran garanti, mais réinstallation tous les 7 jours avec un compte Apple gratuit).
