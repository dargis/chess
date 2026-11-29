# Échecs

Un jeu d'échecs web en JavaScript pur, pensé d'abord pour le téléphone et confortable sur PC. On y joue contre l'ordinateur (Stockfish), du débutant au maître. Comme le [Sudoku](https://github.com/dargis/sudoku), le but est d'**apprendre en jouant** : le mode Apprendre (ouvertures expliquées, retour sur les coups, motifs tactiques) arrive par étapes.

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

### Raccourcis clavier
| Touche | Action |
|---|---|
| ← / → | Coup précédent / suivant |
| ↑ / ↓ | Début / fin de la partie |
| U ou Ctrl+Z | Annuler |
| F | Retourner l'échiquier |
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
Les tests couvrent les règles (mat, pat, roque, prise en passant, promotion), l'annulation, la sauvegarde, les réglages des niveaux du moteur, la parité des traductions et la liste des fichiers mis en cache pour le hors ligne.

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
src/
  engine/levels.js      Niveaux → réglages UCI (Elo limité, Skill Level, profondeur)
  engine/stockfish.js   Pilote UCI du moteur dans un Web Worker
  game/game.js          Modèle de partie : coups, annulation, fin de partie, PGN, sauvegarde
  ui/board.js           Échiquier : saisie, promotion, surlignages
  ui/*.js               Icônes, sons et vibrations, stockage local
  i18n.js               Traductions
  main.js               Contrôleur de l'interface
  styles.css            Design, thèmes (base commune avec le Sudoku)
test/                   Tests unitaires (node --test)
tools/icons.mjs         Génération des icônes PNG
```

## Feuille de route

1. ✅ Version jouable contre l'ordinateur.
2. Ouvertures : reconnaissance (codes ECO), idées et plans, coups recommandés expliqués, statistiques Lichess quand le réseau est disponible.
3. Retour sur les coups : bon coup, imprécision, erreur, gaffe, avec explication et meilleur coup ; indices progressifs.
4. Motifs tactiques : fourchette, clouage, enfilade, attaque à la découverte.
5. Fiches de cours et exercices.

## Licences

Le code de l'application est à toi. Stockfish est distribué sous GPL-3 (voir `vendor/stockfish/Copying.txt`) ; chess.js sous BSD-2 ; cm-chessboard sous MIT.
