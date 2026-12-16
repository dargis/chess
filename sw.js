// Service worker : l'application fonctionne entièrement hors ligne (moteur Stockfish compris).
// La liste ASSETS est vérifiée par test/assets.test.js : tout fichier de src/ et vendor/ chargé par l'appli doit y figurer.
const VERSION = 'chess-v0.6.0';
const ASSETS = [
  './',
  'icons/icon-180.png',
  'icons/icon-192.png',
  'icons/icon-512.png',
  'icons/icon.svg',
  'index.html',
  'locales/en.json',
  'locales/fr.json',
  'data/openings.json',
  'data/openings-guide.json',
  'data/opening-stats.json',
  'src/learn/explain.js',
  'src/learn/opponent.js',
  'src/learn/lichess.js',
  'src/learn/review.js',
  'src/learn/tactics.js',
  'data/puzzles.json',
  'src/learn/openings.js',
  'locales/index.json',
  'manifest.fr.webmanifest',
  'manifest.webmanifest',
  'src/engine/levels.js',
  'src/engine/stockfish.js',
  'src/game/game.js',
  'src/i18n.js',
  'src/main.js',
  'src/styles.css',
  'src/ui/board.js',
  'src/ui/feedback.js',
  'src/ui/icons.js',
  'src/ui/store.js',
  'vendor/chess.js/chess.js',
  'vendor/cm-chessboard/assets/chessboard.css',
  'vendor/cm-chessboard/assets/extensions/arrows/arrows.css',
  'vendor/cm-chessboard/assets/extensions/arrows/arrows.svg',
  'vendor/cm-chessboard/assets/extensions/markers/markers.css',
  'vendor/cm-chessboard/assets/extensions/markers/markers.svg',
  'vendor/cm-chessboard/assets/extensions/promotion-dialog/promotion-dialog.css',
  'vendor/cm-chessboard/assets/pieces/standard.svg',
  'vendor/cm-chessboard/assets/pieces/staunty.svg',
  'vendor/cm-chessboard/src/Chessboard.js',
  'vendor/cm-chessboard/src/extensions/arrows/Arrows.js',
  'vendor/cm-chessboard/src/extensions/markers/Markers.js',
  'vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js',
  'vendor/cm-chessboard/src/lib/Svg.js',
  'vendor/cm-chessboard/src/lib/Utils.js',
  'vendor/cm-chessboard/src/model/ChessboardState.js',
  'vendor/cm-chessboard/src/model/Extension.js',
  'vendor/cm-chessboard/src/model/Position.js',
  'vendor/cm-chessboard/src/view/ChessboardView.js',
  'vendor/cm-chessboard/src/view/PositionAnimationsQueue.js',
  'vendor/cm-chessboard/src/view/VisualMoveInput.js',
  'vendor/stockfish/stockfish-19-lite-single.js',
  'vendor/stockfish/stockfish-19-lite-single.wasm',
];
self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(ASSETS)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});
// Réseau d'abord (mises à jour immédiates), cache en secours (hors ligne).
self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      // Pas d'URL avec paramètres en cache : le retour de Lichess (?code=…&state=…) ne doit pas y rester.
      if (res.ok && !new URL(e.request.url).search) {
        const copy = res.clone();
        caches.open(VERSION).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match('index.html')))
  );
});
