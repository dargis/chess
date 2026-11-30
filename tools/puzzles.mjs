// Génère data/puzzles.json : exercices par motif, tirés de la base de problèmes Lichess
// (domaine public, CC0 : https://database.lichess.org/#puzzles).
//
// Usage : node tools/puzzles.mjs fichier1.csv [fichier2.csv …]
// Chaque CSV a l'en-tête Lichess : PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes,…
// Chaque problème est vérifié (coups légaux), puis on garde jusqu'à 40 problèmes par motif,
// répartis sur l'échelle de difficulté.
import { readFileSync, writeFileSync } from 'node:fs';
import { Chess } from '../vendor/chess.js/chess.js';

const THEMES = { fork: 'fork', pin: 'pin', skewer: 'skewer', discovery: 'discoveredAttack' };
const PER_MOTIF = 40;

function parseCsv(text) {
  const [head, ...lines] = text.split(/\r?\n/).filter(Boolean);
  const cols = head.split(',');
  return lines.map((l) => Object.fromEntries(l.split(',').map((v, i) => [cols[i], v])));
}

function valid(fen, moves) {
  try {
    const c = new Chess(fen);
    for (const u of moves) c.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
    return true;
  } catch { return false; }
}

const rows = new Map();
for (const f of process.argv.slice(2)) for (const r of parseCsv(readFileSync(f, 'utf8'))) if (r.PuzzleId && r.FEN) rows.set(r.PuzzleId, r);

const out = {};
for (const [motif, theme] of Object.entries(THEMES)) {
  const list = [...rows.values()]
    .filter((r) => r.Themes.split(' ').includes(theme))
    .map((r) => ({ id: r.PuzzleId, fen: r.FEN, moves: r.Moves.split(' '), rating: Number(r.Rating), pop: Number(r.Popularity) }))
    .filter((p) => p.rating >= 500 && p.rating <= 2300 && p.pop >= 50 && p.moves.length >= 2 && p.moves.length <= 8 && valid(p.fen, p.moves))
    .sort((a, b) => a.rating - b.rating);
  // Répartition régulière sur l'échelle des difficultés.
  const pick = list.length <= PER_MOTIF ? list : Array.from({ length: PER_MOTIF }, (_, i) => list[Math.round(i * (list.length - 1) / (PER_MOTIF - 1))]);
  out[motif] = pick.map((p) => [p.id, p.fen, p.moves.join(' '), p.rating]);
  console.log(motif, list.length, '→', out[motif].length);
}
writeFileSync(new URL('../data/puzzles.json', import.meta.url), JSON.stringify(out) + '\n');
