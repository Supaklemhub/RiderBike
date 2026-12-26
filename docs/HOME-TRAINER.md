# Home trainer : ce que RiderBike envoie (audit du 26/12, 0.23.8)

Chaîne : parcours → `motion` (physique, 10 fois par seconde) → `sendGrade` (`main.ts`, 1 fois par
seconde et à chaque changement de vitesse) → `Trainer` (FTMS) → home trainer.

| Élément | Vitesse à l'écran | Résistance du home trainer |
|---|---|---|
| Montée | oui | pente × difficulté |
| Descente | oui | pente entière (bornée à −10 %) |
| Vent | oui | pente équivalente, non réduite par la difficulté |
| Revêtement, pluie (pavés, terre) | oui | pente équivalente |
| Cadre, roues, pneus, casque, prolongateurs, position | oui | pente équivalente (effet faible, ≈ 0,1 %) |
| Masse du vélo | oui | pente équivalente en côte |
| Inertie des roues, rendement de la transmission | oui | non (la commande FTMS ne le permet pas) |
| Aspiration | oui | en plus : −1,5 % et moitié de l'air dans la roue |
| Vitesses (24) | non (seule la puissance compte) | `trainerGrade` (`app/gears.ts`) |

- Air demandé : 0,2 kg/m (0,1 en plein abri). L'écart d'équipement, de vent et de revêtement est
  plafonné à ±3 % (`equivalentGrade`).
- Séance (ERG) : puissance imposée ; les boutons changent l'intensité, pas les vitesses.
- Pause et pause café : arrêt FTMS ; reprise : redémarrage et dernière consigne.
- Sortie quittée et terminée : retour à 0 %.
- Une seule consigne en route ; la dernière gagne. Écriture limitée à 3 s, réponse à 2 s ; renvoi
  toutes les 10 s ; « contrôle non autorisé » → reprise du contrôle.
- Limite : le home trainer calcule la force de la pente avec **son** poids supposé, pas celui du
  profil. Non vérifié sur matériel réel depuis la 0.23.8 : utiliser Tests iPad › Test du home trainer.
