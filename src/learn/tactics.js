// Motifs tactiques : fourchette, clouage, enfilade, attaque à la découverte.
// Détection géométrique (pure, testée sans navigateur) ; Stockfish confirme ensuite
// que le coup est bon et qu'il gagne vraiment du matériel (ou mate).
import { Chess } from '../../vendor/chess.js/chess.js';

export const MOTIFS = ['fork', 'pin', 'skewer', 'discovery'];
const V = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const FILES = 'abcdefgh';
const SQUARES = [...FILES].flatMap((f) => [1, 2, 3, 4, 5, 6, 7, 8].map((r) => f + r));
const at = (f, r) => FILES[f] + (r + 1);
const coords = (s) => [FILES.indexOf(s[0]), Number(s[1]) - 1];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIRS = { b: DIAG, r: ORTHO, q: [...DIAG, ...ORTHO] };

/** Les deux premières pièces rencontrées dans une direction, avec les cases vides traversées. */
function ray(c, from, [df, dr]) {
  const out = [];
  const path = [];
  let [f, r] = coords(from);
  for (;;) {
    f += df; r += dr;
    if (f < 0 || f > 7 || r < 0 || r > 7) break;
    const s = at(f, r);
    const p = c.get(s);
    if (p) { out.push({ sq: s, type: p.type, color: p.color, path: [...path] }); if (out.length === 2) break; }
    else path.push(s);
  }
  return out;
}

function play(c, uci) {
  try { return c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; }
}
const undefended = (c, sq, color) => c.attackers(sq, color).length === 0;

/**
 * Motif tactique créé par un coup (UCI), ou null.
 * @returns {null | { motif, move, san, from, to, piece, check, targets: [{sq,type}], line: string[], slider? }}
 */
export function detectMotif(fen, uci) {
  const c = new Chess(fen);
  const me = c.turn();
  const op = me === 'w' ? 'b' : 'w';
  const mv = play(c, uci);
  if (!mv) return null;
  const P = c.get(mv.to);
  const base = { move: uci, san: mv.san, from: mv.from, to: mv.to, piece: P.type, check: c.inCheck() };
  const found = [];

  // Attaque à la découverte : la pièce qui part démasque une pièce à longue portée.
  for (const s of SQUARES) {
    const p = c.get(s);
    if (!p || p.color !== me || !DIRS[p.type] || s === mv.to) continue;
    for (const d of DIRS[p.type]) {
      const h = ray(c, s, d)[0];
      if (!h || h.color !== op || !h.path.includes(mv.from)) continue;
      if (h.type === 'k' || V[h.type] > V[p.type] || (h.type !== 'p' && undefended(c, h.sq, op))) {
        found.push({ ...base, motif: 'discovery', slider: { sq: s, type: p.type }, targets: [{ sq: h.sq, type: h.type }], line: [s, ...h.path, h.sq] });
      }
    }
  }

  // Fourchette : la pièce jouée attaque au moins deux cibles intéressantes.
  const targets = SQUARES.map((s) => ({ sq: s, p: c.get(s) }))
    .filter(({ sq, p }) => p && p.color === op && p.type !== 'p' && c.attackers(sq, me).includes(mv.to))
    .filter(({ sq, p }) => p.type === 'k' || V[p.type] > V[P.type] || undefended(c, sq, op))
    .map(({ sq, p }) => ({ sq, type: p.type }));
  if (targets.length >= 2) found.push({ ...base, motif: 'fork', targets: targets.sort((a, b) => V[b.type] - V[a.type]), line: [] });

  // Clouage et enfilade : deux pièces adverses alignées devant la pièce jouée.
  if (DIRS[P.type]) {
    for (const d of DIRS[P.type]) {
      const [a, b] = ray(c, mv.to, d);
      if (!a || !b || a.color !== op || b.color !== op) continue;
      const line = [mv.to, ...a.path, a.sq, ...b.path, b.sq];
      if (a.type !== 'k' && V[b.type] > V[a.type] && 'kqr'.includes(b.type)) {
        found.push({ ...base, motif: 'pin', targets: [{ sq: a.sq, type: a.type }, { sq: b.sq, type: b.type }], line, absolute: b.type === 'k' });
      } else if ((a.type === 'k' || V[a.type] > V[b.type]) && V[b.type] >= 3) {
        found.push({ ...base, motif: 'skewer', targets: [{ sq: a.sq, type: a.type }, { sq: b.sq, type: b.type }], line });
      }
    }
  }
  const order = ['discovery', 'fork', 'skewer', 'pin'];
  found.sort((x, y) => order.indexOf(x.motif) - order.indexOf(y.motif));
  return found[0] || null;
}

/** Matériel (camp `color` moins l'adversaire). */
export function material(c, color) {
  let n = 0;
  for (const row of c.board()) for (const p of row) if (p && p.type !== 'k') n += (p.color === color ? 1 : -1) * V[p.type];
  return n;
}

/**
 * Gain de matériel le long d'une variante, pour le camp au trait.
 * Mesuré après une réponse adverse (nombre pair de demi-coups), sur 8 demi-coups au plus.
 */
export function pvGain(fen, pv, maxPlies = 8) {
  const c = new Chess(fen);
  const me = c.turn();
  const start = material(c, me);
  let gain = 0;
  const n = Math.min(pv.length, maxPlies);
  for (let i = 0; i < n; i++) {
    if (!play(c, pv[i])) break;
    if (i % 2 === 1 || i === pv.length - 1) gain = material(c, me) - start; // ou fin de la variante
  }
  return gain;
}

/**
 * Tactique à jouer dans la position, d'après les lignes de Stockfish (MultiPV, triées).
 * On garde un coup proche du meilleur, qui forme un motif et gagne au moins 2 points (ou mate).
 */
export function findTactic(fen, lines, { tolerance = 40 } = {}) {
  if (!lines || !lines.length) return null;
  const best = lines[0];
  const score = (l) => (l.mate !== null && l.mate !== undefined ? (l.mate > 0 ? 100000 - l.mate : -100000 - l.mate) : l.cp ?? 0);
  for (const l of lines) {
    if (!l.move || score(best) - score(l) > tolerance) continue;
    const d = detectMotif(fen, l.move);
    if (!d) continue;
    const mate = l.mate !== null && l.mate !== undefined && l.mate > 0 ? l.mate : null;
    const gain = pvGain(fen, l.pv || [l.move]);
    if (mate || gain >= 2) return { ...d, pv: (l.pv || []).slice(0, 6), gain, mate };
  }
  return null;
}

/** La suite d'une variante en notation SAN (pour l'affichage). */
export function pvSan(fen, pv, max = 6) {
  const c = new Chess(fen);
  const out = [];
  for (const u of pv.slice(0, max)) {
    const m = play(c, u);
    if (!m) break;
    out.push({ san: m.san, color: m.color, moveNo: Number(c.fen().split(' ')[5]) - (m.color === 'b' ? 1 : 0) });
  }
  return out;
}
