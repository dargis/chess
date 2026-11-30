// Ouvertures : reconnaissance de la position (base ECO de Lichess, ~3 900 lignes, hors ligne),
// fiches pédagogiques et coups « de théorie » à partir de la position courante.
//
// La base est indexée par position (EPD) et non par suite de coups : une ouverture est reconnue
// même quand on y arrive par un autre ordre de coups (transposition).
import { Chess } from '../../vendor/chess.js/chess.js';

let book = null;   // { epd: [eco, nom, poids] }
let guide = null;  // { clé: { fr: fiche, en: fiche } }
let stats = null;  // { epd: [parties, san, part ‰, blancs ‰, nulles ‰, …] }, voir tools/opening-stats.mjs

const epd = (fen) => fen.split(' ').slice(0, 4).join(' ');

/** Charge la base et les fiches (une fois). En test, on peut injecter les données. */
export async function loadOpenings(inject = null) {
  if (inject) { book = inject.book; guide = inject.guide; stats = inject.stats?.positions || null; return; }
  if (book) return;
  const get = async (p) => {
    const inline = globalThis.__CHESS_DATA__?.[p];
    if (inline) return inline;
    const r = await fetch(new URL(`../../data/${p}.json`, import.meta.url));
    if (!r.ok) throw new Error(`${p}: ${r.status}`);
    return r.json();
  };
  // Les statistiques sont un complément : leur absence ne doit pas priver de la théorie.
  [book, guide, stats] = await Promise.all([get('openings'), get('openings-guide'), get('opening-stats').then((d) => d.positions, () => null)]);
}
export const openingsReady = () => !!book;

/** Entrée de la base pour une position, ou null. */
export function lookup(fen) {
  const e = book?.[epd(fen)];
  return e ? { eco: e[0], name: e[1], weight: e[2] } : null;
}

/**
 * Ouverture de la partie : la dernière position répertoriée de l'historique.
 * @param {string[]} fens positions après chaque demi-coup (index 0 = après le 1er coup)
 * @returns {null | {eco, name, weight, ply, inBook: boolean}}
 *   ply : demi-coup où cette position a été atteinte ; inBook : la position actuelle est répertoriée.
 */
export function identify(fens) {
  for (let i = fens.length - 1; i >= 0; i--) {
    const e = lookup(fens[i]);
    if (e) return { ...e, ply: i + 1, inBook: i === fens.length - 1 };
  }
  return null;
}

/**
 * Statistiques Lichess embarquées pour une position (sans compte ni réseau), au format de lichess.explorer().
 * @returns {null | {total:number, moves: Array<{san, games, white, draws, black}>}}
 */
export function bookStats(fen) {
  const s = stats?.[epd(fen)];
  if (!s) return null;
  const moves = [];
  for (let i = 1; i < s.length; i += 4) {
    const games = s[0] * s[i + 1] / 1000, white = games * s[i + 2] / 1000, draws = games * s[i + 3] / 1000;
    moves.push({ san: s[i], games, white, draws, black: Math.max(0, games - white - draws) });
  }
  return { total: s[0], moves };
}

/** Découpe « Famille: Variante, Sous-variante ». */
export function splitName(name) {
  const i = name.indexOf(':');
  return i < 0 ? { family: name, variation: '' } : { family: name.slice(0, i), variation: name.slice(i + 1).trim() };
}

/** Fiche pédagogique la plus précise pour un nom d'ouverture, dans la langue demandée. */
export function guideFor(name, lang = 'en') {
  if (!guide || !name) return null;
  let best = null, score = 0;
  for (const key of Object.keys(guide)) {
    let s = 0;
    const colon = name.indexOf(':');
    // Une variante nommée après « : » (ex. « …: London System ») l'emporte sur la famille.
    if (colon >= 0 && name.slice(colon + 1).includes(key)) s = 1000 + key.length;
    else if (name === key || name.startsWith(key + ':') || name.startsWith(key + ',') || name.startsWith(key + ' ')) s = key.length;
    if (s > score) { score = s; best = key; }
  }
  if (!best) return null;
  const g = guide[best];
  return { key: best, ...(g[lang] || g.en) };
}

/**
 * Coups de théorie depuis une position : coups légaux qui mènent à une position répertoriée,
 * classés par popularité (nombre de lignes de la base qui passent par la position obtenue).
 */
export function bookMoves(fen, limit = 3) {
  if (!book) return [];
  const c = new Chess(fen);
  const out = [];
  for (const m of c.moves({ verbose: true })) {
    c.move(m);
    const e = lookup(c.fen());
    c.undo();
    if (e) out.push({ san: m.san, lan: m.lan, from: m.from, to: m.to, opening: e, weight: e.weight });
  }
  out.sort((a, b) => b.weight - a.weight);
  return out.slice(0, limit);
}
