import { Chess } from '../vendor/chess.js/chess.js';
import { writeFileSync } from 'node:fs';
// Source : https://github.com/lichess-org/chess-openings (domaine public). Usage : node tools/openings.mjs
// Base d'ouvertures indexée par position (EPD : pièces, trait, roques, en passant).
// Valeur : [eco, nom, poids] ; poids = nombre de lignes répertoriées qui passent par cette position
// (mesure de popularité « théorique », utilisée hors ligne pour classer les coups conseillés).
const named = {}, weight = {};
const SRC = 'https://raw.githubusercontent.com/lichess-org/chess-openings/master/';
const epdOf = (c) => { const f = c.fen().split(' '); return f.slice(0, 4).join(' '); };
for (const f of 'abcde') {
  const lines = (await (await fetch(`${SRC}${f}.tsv`)).text()).trim().split('\n').slice(1);
  for (const l of lines) {
    const [eco, name, pgn] = l.split('\t');
    const c = new Chess();
    const sans = pgn.replace(/\d+\.(\.\.)?/g, ' ').trim().split(/\s+/);
    const seen = new Set();
    for (const s of sans) { c.move(s); const e = epdOf(c); if (!seen.has(e)) { seen.add(e); weight[e] = (weight[e] || 0) + 1; } }
    const epd = epdOf(c);
    if (!named[epd] || named[epd][2] > sans.length) named[epd] = [eco, name, sans.length];
  }
}
// chess.js met la case en passant même si aucune prise n'est possible : on normalise côté appli de la même façon (fen de chess.js).
const data = {};
for (const [k, v] of Object.entries(named)) data[k] = [v[0], v[1], weight[k] || 1];
writeFileSync(new URL('../data/openings.json', import.meta.url), JSON.stringify(data));
console.log(Object.keys(data).length, (JSON.stringify(data).length / 1024).toFixed(0) + ' KB');
