# Échecs

Un jeu d'échecs web en JavaScript pur, pensé d'abord pour le téléphone et confortable sur PC. On y joue contre l'ordinateur (Stockfish), du débutant au maître. Comme le [Sudoku](https://github.com/dargis/sudoku), le but est d'**apprendre en jouant** grâce au mode Apprendre, enrichi étape par étape.

L'application s'installe sur l'écran d'accueil (PWA), fonctionne **hors ligne** (le moteur tourne dans le navigateur) et existe en **français** et en **anglais** (langue détectée automatiquement, sélecteur 🌐, `?lang=fr` ou `?lang=en` dans l'URL).

**Jouer en ligne :** https://dargis.github.io/chess/

## Fonctionnalités (étape 1 : version jouable)

- **6 niveaux** : Débutant (≈ 600 Elo), Facile (≈ 1000), Moyen (≈ 1400), Difficile (≈ 1800), Expert (≈ 2200), Maître (Stockfish à pleine puissance).
- **Choix de la couleur** : blancs, noirs ou hasard. L'échiquier s'oriente du côté du joueur.
- **Règles complètes** : roque, prise en passant, promotion (choix de la pièce ou dame automatique), échec et mat, pat, triple répétition, règle des 50 coups, matériel insuffisant.
- **Saisie au toucher ou à la souris** : toucher la pièce puis la case, ou glisser-déposer. Les coups possibles sont marqués d'un point.
- **Annuler** (ton coup et la réponse de l'ordinateur), **retourner** l'échiquier, **parcourir** la partie coup par coup (← →, ou toucher un coup dans la liste).
- Liste des coups en notation algébrique, pièces prises et avantage matériel, surlignage du dernier coup et du roi en échec.
- **Sauvegarde automatique** : on ferme, on revient, la partie reprend.
- Résultat de fin de partie, **statistiques** par niveau, **copie de la partie en PGN** (pour l'analyser sur Lichess, par exemple).
- Thèmes clair, sombre, contraste élevé ; 4 couleurs d'échiquier ; 2 jeux de pièces ; sons et vibrations.

## Mode Apprendre (étape 2 : ouvertures)

Activé par défaut ; bouton **Apprendre** (ou touche L) pendant la partie, ou interrupteur sur l'accueil.

- **Ouverture reconnue à chaque coup** : code ECO, nom et variante, même quand on y arrive par un autre ordre de coups (la base est indexée par position). Base ouverte de Lichess, 3 865 positions, embarquée : fonctionne hors ligne.
- **Fiche de l'ouverture** (toucher le nom) : l'idée, les plans des Blancs et des Noirs, un piège ou conseil clé. 57 fiches rédigées en français et en anglais (italienne, espagnole, sicilienne, française, Caro-Kann, gambit dame, est-indienne, Londres…).
- **Coups conseillés** quand c'est ton tour : 2 ou 3 coups de théorie, avec flèches sur l'échiquier (toucher un coup pour l'isoler) et **pourquoi** les jouer : développement, centre, roque, fianchetto, clouage, menace, point faible f7…
- **Retour sur ton dernier coup** : théorie, hors théorie ou jeu libre, avec ses idées et les mises en garde (dame sortie tôt, roi qui perd le roque, cavalier au bord…).
- **Le coup de l'adversaire** est expliqué aussi : son verdict (Stockfish), l'ouverture qu'il choisit et son plan, ce qu'il **menace** (mat en 1, pièce à prendre) et ses idées (centre, développement…). S'il se trompe, l'appli te le signale sans dévoiler la punition ; en revue (← →), elle montre pourquoi.
- **Hors théorie**, l'appli rappelle les principes : pièces à développer, roquer, centre.
- **Statistiques Lichess sans compte** : les conseils montrent les coups réellement joués sur Lichess (1400 à 2200 Elo) et leurs résultats, pour les positions de la théorie. Elles sont embarquées : tout marche hors ligne. Se connecter (Réglages → Lichess, compte gratuit) reste facultatif : les chiffres sont alors à jour et couvrent aussi les positions moins courantes. Ailleurs, l'appli utilise sa base locale.
- `tools/opening-stats.mjs` régénère `data/opening-stats.json` (cinq à six heures, reprise possible, autorisation Lichess demandée dans le navigateur, aucun jeton enregistré).
- Notation en français (R, D, T, F, C) quand l'appli est en français.

## Retour sur tes coups (étape 3)

Un second Stockfish, à pleine force, analyse chaque coup en arrière-plan (environ 0,7 s par position) sans ralentir l'adversaire.

- **Verdict de chaque coup** (mode Apprendre) : théorie, meilleur coup, excellent, bon, imprécision (?!), erreur (?) ou gaffe (??). La méthode est celle de Lichess : l'évaluation devient des chances de gain, et la perte de chances décide du verdict (10 % imprécision, 20 % erreur, 30 % gaffe).
- **Pourquoi c'est une erreur** : pièce laissée en prise, matériel perdu après la réponse adverse, mat permis ou raté, et ce qu'apportait le meilleur coup.
- **Voir** : revient sur la position d'avant, avec ton coup en flèche rouge et le meilleur en flèche verte. En revue (← →), chaque coup du joueur s'affiche ainsi.
- **Indice progressif** (bouton Indice ou touche H) : 1er appui, la pièce à jouer ; 2e, la flèche du coup ; 3e, pourquoi ce coup.
- **Bilan de fin de partie** : précision (formule Lichess), nombre d'imprécisions, d'erreurs et de gaffes, indices utilisés, et les 3 moments clés à revoir d'un toucher.
- Le bouton Retourner passe dans le menu de la partie (touche F toujours active).

## Motifs tactiques (étape 4)

Comme les techniques du Sudoku : quand un motif est jouable, le mode Apprendre le signale (« tactique possible ⚡ »).

- **4 motifs** : fourchette, clouage, enfilade, attaque à la découverte. La détection est géométrique ; Stockfish confirme que le coup est parmi les meilleurs et qu'il gagne au moins 2 points de matériel (ou mate).
- **Trouve-la** : tu cherches seul, avec des indices (les cibles, puis la pièce, puis la solution).
- **Montre-moi**, en 3 temps : *motif* (les pièces visées), *raisonnement* (le coup et ses flèches), *conséquence* (la suite probable et le gain). Puis « Jouer ce coup ».
- **Maîtrise** : une étoile à 1, 3 et 6 motifs trouvés seul ; fiches des motifs dans le menu de la partie.
- Le retour sur les coups nomme les motifs : « Permet Cc7+. Motif : fourchette », « Tu as raté un motif : clouage ».

## Entraînement tactique (étape 5)

Depuis l'accueil (carte **Entraînement tactique**) ou le menu de la partie (Motifs tactiques → S'entraîner).

- **Leçon** pour chaque motif : l'idée, comment le repérer, un conseil, puis un **exemple expliqué** en 3 temps (motif, raisonnement, conséquence) sur une vraie position.
- **40 exercices par motif** (160 en tout), tirés de la base de problèmes de Lichess (domaine public), du plus facile au plus difficile. Ils sont embarqués : tout marche hors ligne.
- Pendant un exercice : l'adversaire joue son coup, puis c'est à toi. **Indice** (les cibles, puis la pièce, puis la solution), **Solution** expliquée en 3 temps, **Recommencer**, **Suivant**. Tout mat est accepté.
- Réussi sans aide : l'exercice compte dans ta progression (barre par motif) et dans ta **maîtrise** (étoiles à 1, 3 et 6). Avec aide : il reste à refaire.
- Tous réussis ? En ligne, Lichess fournit de nouveaux problèmes du même thème (connexion Lichess facultative : elle évite ceux déjà vus).
- `tools/puzzles.mjs` régénère `data/puzzles.json` à partir de fichiers CSV de la base Lichess.

### Raccourcis clavier
| Touche | Action |
|---|---|
| ← / → | Coup précédent / suivant |
| ↑ / ↓ | Début / fin de la partie |
| U ou Ctrl+Z | Annuler |
| H | Indice (appuyer encore pour en savoir plus) |
| F | Retourner l'échiquier |
| L | Mode Apprendre |
| N | Menu de la partie |
| Échap | Fermer une fenêtre |

## Lancer en local

Aucune compilation : ce sont des fichiers statiques.

```bash
npx http-server -c-1 -p 8080 .
# ou : python -m http.server 8080
```
Puis ouvrir http://localhost:8080 . Depuis le téléphone sur le même Wi-Fi : http://ADRESSE-IP-DU-PC:8080 .

## Tests

```bash
npm test
```
Les tests couvrent la reconnaissance des ouvertures (transpositions comprises), les explications des coups, les fiches, les règles (mat, pat, roque, prise en passant, promotion), l'annulation, la sauvegarde, les réglages des niveaux du moteur, la parité des traductions et la liste des fichiers mis en cache pour le hors ligne.

## Publier (GitHub Pages)

Settings → Pages → *Deploy from a branch* → `main` / `/ (root)`. Adresse : https://dargis.github.io/chess/

## Architecture

```
index.html              Écrans (accueil, partie)
manifest*.webmanifest   PWA, un par langue
locales/                Textes FR / EN (même système que le Sudoku)
sw.js                   Service worker : hors ligne, moteur compris
vendor/
  stockfish/            Stockfish 19 « lite », WASM mono-thread (≈ 1,8 Mo, GPL-3)
  chess.js/             Règles du jeu (BSD-2)
  cm-chessboard/        Échiquier SVG, toucher et glisser-déposer (MIT)
data/
  openings.json         Base d'ouvertures par position (générée par tools/openings.mjs)
  openings-guide.json   Fiches pédagogiques FR / EN
  opening-stats.json    Statistiques Lichess embarquées (positions de la théorie)
  puzzles.json          160 exercices par motif (base de problèmes Lichess, CC0)
src/
  learn/openings.js     Reconnaissance des ouvertures, coups de théorie, fiches
  learn/explain.js      Pourquoi un coup : principes d'ouverture et mises en garde
  learn/lichess.js      Connexion Lichess (OAuth PKCE) et explorateur d'ouvertures
  learn/tactics.js      Motifs tactiques : détection, gain le long de la variante
  learn/review.js       Verdict des coups (chances de gain), explications, précision, bilan
  engine/levels.js      Niveaux → réglages UCI (Elo limité, Skill Level, profondeur)
  engine/stockfish.js   Pilote UCI du moteur dans un Web Worker (jeu et analyse)
  game/game.js          Modèle de partie : coups, annulation, fin de partie, PGN, sauvegarde
  ui/board.js           Échiquier : saisie, promotion, surlignages
  ui/*.js               Icônes, sons et vibrations, stockage local
  i18n.js               Traductions
  main.js               Contrôleur de l'interface
  styles.css            Design, thèmes (base commune avec le Sudoku)
test/                   Tests unitaires (node --test)
tools/icons.mjs         Génération des icônes PNG
tools/openings.mjs      Régénère data/openings.json depuis lichess-org/chess-openings
tools/opening-stats.mjs Régénère data/opening-stats.json depuis l'explorateur Lichess
tools/puzzles.mjs       Régénère data/puzzles.json (exercices) depuis des CSV de la base Lichess
```

## Feuille de route

1. ✅ Version jouable contre l'ordinateur.
2. ✅ Ouvertures : reconnaissance (codes ECO), idées et plans, coups recommandés expliqués, statistiques Lichess.
3. ✅ Retour sur les coups : bon coup, imprécision, erreur, gaffe, avec explication et meilleur coup ; indices progressifs ; bilan de partie.
4. ✅ Motifs tactiques : fourchette, clouage, enfilade, attaque à la découverte.
5. ✅ Leçons et exercices par motif, maîtrise en étoiles.

## Licences

Le code de l'application est à toi. Stockfish est distribué sous GPL-3 (voir `vendor/stockfish/Copying.txt`) ; chess.js sous BSD-2 ; cm-chessboard sous MIT. Les noms d’ouvertures et les exercices viennent de Lichess (domaine public, CC0).
