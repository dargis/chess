// Modèle de partie : règles (chess.js), historique, annulation, fin de partie, sauvegarde.
import { Chess } from '../../vendor/chess.js/chess.js';

export const PIECE_VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const START_COUNT = { p: 8, n: 2, b: 2, r: 2, q: 1 };

export class Game {
  /**
   * @param {Object} o
   * @param {string} o.level identifiant du niveau
   * @param {'w'|'b'} o.playerColor couleur du joueur
   * @param {string[]} [o.moves] coups joués, en notation UCI (e2e4, e7e8q)
   */
  constructor({ level = 'medium', playerColor = 'w', moves = [], resigned = false, colorChoice = null, startedAt = Date.now(), id = null, notes = {}, hints = 0 } = {}) {
    this.level = level;
    this.playerColor = playerColor;
    this.colorChoice = colorChoice || playerColor; // 'w' | 'b' | 'random' (pour « rejouer »)
    this.startedAt = startedAt;
    this.id = id || `${startedAt.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
    this.resigned = resigned;
    this.notes = { ...notes }; // retour sur les coups du joueur, par indice de demi-coup
    this.hints = hints;        // indices demandés pendant la partie
    this.chess = new Chess();
    for (const m of moves) {
      if (!this.move(m)) break;
    }
  }

  get fen() { return this.chess.fen(); }
  get turn() { return this.chess.turn(); }
  get computerColor() { return this.playerColor === 'w' ? 'b' : 'w'; }
  get isPlayerTurn() { return !this.isOver && this.turn === this.playerColor; }
  get isOver() { return this.resigned || this.chess.isGameOver(); }
  get inCheck() { return this.chess.inCheck(); }
  get ply() { return this.chess.history().length; }

  /** Joue un coup (objet {from,to,promotion} ou chaîne UCI/SAN). Renvoie le coup détaillé, ou null s'il est illégal. */
  move(m) {
    if (this.resigned) return null;
    let arg = m;
    if (typeof m === 'string' && /^[a-h][1-8][a-h][1-8][qrbn]?$/.test(m)) {
      arg = { from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] };
    }
    try { return this.chess.move(arg); } catch { return null; }
  }

  /** Coups légaux (détaillés) ; depuis une case si `square` est donnée. */
  legalMoves(square = null) {
    return square ? this.chess.moves({ square, verbose: true }) : this.chess.moves({ verbose: true });
  }

  /** Le coup from→to est-il une promotion légale ? */
  isPromotion(from, to) {
    return this.legalMoves(from).some((m) => m.to === to && m.promotion);
  }

  /**
   * Annule le dernier coup du joueur (et la réponse de l'ordinateur qui a suivi).
   * Renvoie le nombre de demi-coups retirés (0 si rien à annuler).
   */
  undo() {
    if (this.resigned) this.resigned = false;
    const h = this.chess.history({ verbose: true });
    if (!h.length) return 0;
    let n = 0;
    // Retire jusqu'au dernier coup du joueur inclus.
    while (this.chess.history().length) {
      const last = this.chess.undo();
      n++;
      if (last.color === this.playerColor) break;
    }
    const len = this.chess.history().length;
    for (const k of Object.keys(this.notes)) if (Number(k) >= len) delete this.notes[k];
    return n;
  }
  canUndo() {
    return this.chess.history({ verbose: true }).some((m) => m.color === this.playerColor);
  }

  resign() { if (!this.isOver) this.resigned = true; }

  /**
   * État de fin de partie, du point de vue du joueur.
   * @returns {null | {result: 'win'|'loss'|'draw', reason: string}}
   */
  outcome() {
    if (this.resigned) return { result: 'loss', reason: 'resign' };
    const c = this.chess;
    if (c.isCheckmate()) return { result: c.turn() === this.playerColor ? 'loss' : 'win', reason: 'checkmate' };
    if (c.isStalemate()) return { result: 'draw', reason: 'stalemate' };
    if (c.isInsufficientMaterial()) return { result: 'draw', reason: 'material' };
    if (c.isThreefoldRepetition()) return { result: 'draw', reason: 'repetition' };
    if (c.isDraw()) return { result: 'draw', reason: 'fifty' };
    return null;
  }

  /** Historique détaillé (SAN, from, to, piece, captured, color, before, after…). */
  history() { return this.chess.history({ verbose: true }); }
  /** Coups en notation UCI. */
  uciMoves() { return this.history().map((m) => m.lan); }

  /** Position (FEN) après `ply` demi-coups (0 = position initiale). */
  fenAt(ply) {
    const h = this.history();
    if (ply <= 0) return h.length ? h[0].before : this.fen;
    return h[Math.min(ply, h.length) - 1].after;
  }

  /** Pièces prises par chaque camp et différence de matériel (positive : avantage blanc). */
  material(fen = this.fen) {
    const counts = { w: { p: 0, n: 0, b: 0, r: 0, q: 0 }, b: { p: 0, n: 0, b: 0, r: 0, q: 0 } };
    const board = fen.split(' ')[0];
    for (const ch of board) {
      if (!/[pnbrqPNBRQ]/.test(ch)) continue;
      const color = ch === ch.toUpperCase() ? 'w' : 'b';
      counts[color][ch.toLowerCase()]++;
    }
    // captured.w : pièces noires prises par les blancs.
    const captured = { w: [], b: [] };
    let score = { w: 0, b: 0 };
    for (const t of ['q', 'r', 'b', 'n', 'p']) {
      const missingB = Math.max(0, START_COUNT[t] - counts.b[t]);
      const missingW = Math.max(0, START_COUNT[t] - counts.w[t]);
      for (let i = 0; i < missingB; i++) captured.w.push(t);
      for (let i = 0; i < missingW; i++) captured.b.push(t);
      score.w += counts.w[t] * PIECE_VALUE[t];
      score.b += counts.b[t] * PIECE_VALUE[t];
    }
    return { captured, diff: score.w - score.b };
  }

  /** Partie au format PGN. */
  pgn({ white = 'White', black = 'Black', event = 'Chess', date = new Date() } = {}) {
    const c = new Chess();
    const d = `${date.getFullYear()}.${String(date.getMonth() + 1).padStart(2, '0')}.${String(date.getDate()).padStart(2, '0')}`;
    const o = this.outcome();
    let res = '*';
    if (o) {
      if (o.result === 'draw') res = '1/2-1/2';
      else res = (o.result === 'win') === (this.playerColor === 'w') ? '1-0' : '0-1';
    }
    c.setHeader('Event', event);
    c.setHeader('Date', d);
    c.setHeader('White', white);
    c.setHeader('Black', black);
    c.setHeader('Result', res);
    for (const m of this.uciMoves()) c.move({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });
    return c.pgn() + (res !== '*' && !c.pgn().endsWith(res) ? ` ${res}` : '');
  }

  toJSON() {
    return {
      v: 1, id: this.id, level: this.level, playerColor: this.playerColor, colorChoice: this.colorChoice,
      startedAt: this.startedAt, moves: this.uciMoves(), resigned: this.resigned, notes: this.notes, hints: this.hints,
    };
  }
  static fromJSON(o) {
    if (!o || o.v !== 1) return null;
    return new Game(o);
  }
}

/** Couleur effective à partir du choix (« random » tire au sort). */
export function resolveColor(choice, rnd = Math.random()) {
  if (choice === 'w' || choice === 'b') return choice;
  return rnd < 0.5 ? 'w' : 'b';
}
