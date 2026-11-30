// Échiquier : surcouche de cm-chessboard (SVG, glisser-déposer et toucher).
// Gère la saisie des coups, les promotions, les surlignages (dernier coup, échec, coups légaux).
import { Chessboard, COLOR, INPUT_EVENT_TYPE, BORDER_TYPE } from '../../vendor/cm-chessboard/src/Chessboard.js';
import { Markers } from '../../vendor/cm-chessboard/src/extensions/markers/Markers.js';
import { PromotionDialog, PROMOTION_DIALOG_RESULT_TYPE } from '../../vendor/cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js';
import { Arrows } from '../../vendor/cm-chessboard/src/extensions/arrows/Arrows.js';

const ASSETS = new URL('../../vendor/cm-chessboard/assets/', import.meta.url).href;

/** Pièce dessinée avec le même jeu de pièces que l'échiquier (sprite SVG). */
export function pieceSvg(color, type, set = 'standard', cls = '') {
  return `<svg class="piece-ico ${cls}" viewBox="0 0 40 40" aria-hidden="true"><use href="${ASSETS}pieces/${set}.svg#${color}${type}"/></svg>`;
}

export const MARK = {
  last: { class: 'mk-last', slice: 'markerSquare' },
  select: { class: 'mk-select', slice: 'markerSquare' },
  legal: { class: 'mk-legal', slice: 'markerDot' },
  capture: { class: 'mk-capture', slice: 'markerCircle' },
  check: { class: 'mk-check', slice: 'markerCircleFilled' },
  hint: { class: 'mk-hint', slice: 'markerFrame' },
  target: { class: 'mk-target', slice: 'markerCircle' },
  focus: { class: 'mk-focus', slice: 'markerSquare' },
};

export class BoardView {
  /**
   * @param {HTMLElement} el conteneur
   * @param {Object} h
   * @param {(square:string) => Array} h.legalFrom coups légaux depuis une case (détaillés, chess.js)
   * @param {(m:{from,to,promotion}) => boolean} h.onMove applique le coup ; false s'il est illégal
   * @param {() => boolean} h.autoQueen promotion automatique en dame ?
   */
  constructor(el, h) {
    this.el = el;
    this.h = h;
    this.style = { theme: 'wood', pieces: 'standard', coords: true, animate: true };
    this.fen = 'start';
    this.orientation = 'w';
    this.inputColor = null;
    this.marks = { lastMove: null, check: null };
    this.build();
  }

  build() {
    this.board?.destroy();
    this.el.innerHTML = '';
    this.board = new Chessboard(this.el, {
      position: this.fen === 'start' ? 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1' : this.fen,
      orientation: this.orientation === 'w' ? COLOR.white : COLOR.black,
      assetsUrl: ASSETS,
      responsive: true,
      style: {
        cssClass: `theme-${this.style.theme}`,
        showCoordinates: this.style.coords,
        borderType: BORDER_TYPE.none,
        pieces: { file: `pieces/${this.style.pieces}.svg` },
        animationDuration: this.style.animate ? 220 : 0,
      },
      extensions: [{ class: Markers, props: { autoMarkers: null } }, { class: PromotionDialog }, { class: Arrows }],
    });
    this.redrawMarks();
    if (this.inputColor) this.enableInput(this.inputColor);
  }

  setStyle(style) {
    const next = { ...this.style, ...style };
    if (JSON.stringify(next) === JSON.stringify(this.style)) return;
    this.style = next;
    this.build();
  }

  async setPosition(fen, animate = true) {
    this.fen = fen;
    return this.board.setPosition(fen, animate && this.style.animate);
  }

  async setOrientation(color, animate = true) {
    if (color === this.orientation) return;
    this.orientation = color;
    // Sans animation : on reconstruit l'échiquier (évite les conflits avec la file d'animations en cours).
    if (!(animate && this.style.animate)) { this.build(); return; }
    return this.board.setOrientation(color === 'w' ? COLOR.white : COLOR.black, animate && this.style.animate);
  }

  /** Surlignages persistants : dernier coup et roi en échec. */
  setMarks({ lastMove = null, check = null, hint = null } = {}) {
    this.marks = { lastMove, check, hint };
    this.redrawMarks();
  }
  redrawMarks() {
    const b = this.board;
    b.removeMarkers(MARK.last);
    b.removeMarkers(MARK.check);
    b.removeMarkers(MARK.hint);
    const { lastMove, check, hint } = this.marks;
    if (lastMove) { b.addMarker(MARK.last, lastMove.from); b.addMarker(MARK.last, lastMove.to); }
    if (check) b.addMarker(MARK.check, check);
    if (hint) b.addMarker(MARK.hint, hint);
  }

  /** Repères d'une leçon de tactique : cibles (cercles) et pièces clés (cases). */
  setLessonMarks({ targets = [], focus = [] } = {}) {
    const b = this.board;
    b.removeMarkers(MARK.target);
    b.removeMarkers(MARK.focus);
    for (const sq of focus) b.addMarker(MARK.focus, sq);
    for (const sq of targets) b.addMarker(MARK.target, sq);
  }

  clearHints() {
    this.board.removeMarkers(MARK.legal);
    this.board.removeMarkers(MARK.capture);
    this.board.removeMarkers(MARK.select);
  }

  showLegal(square) {
    this.clearHints();
    this.board.addMarker(MARK.select, square);
    if (!this.h.showLegal()) return;
    for (const m of this.h.legalFrom(square)) {
      this.board.addMarker(m.captured ? MARK.capture : MARK.legal, m.to);
    }
  }

  enableInput(color) {
    this.inputColor = color;
    this.board.disableMoveInput();
    this.board.enableMoveInput((e) => this.onInput(e), color === 'w' ? COLOR.white : COLOR.black);
  }
  disableInput() {
    this.inputColor = null;
    this.clearHints();
    this.board.disableMoveInput();
  }

  onInput(e) {
    switch (e.type) {
      case INPUT_EVENT_TYPE.moveInputStarted: {
        const ok = this.h.legalFrom(e.squareFrom).length > 0;
        if (ok) this.showLegal(e.squareFrom);
        return ok;
      }
      case INPUT_EVENT_TYPE.validateMoveInput: {
        this.clearHints();
        const from = e.squareFrom, to = e.squareTo;
        const legal = this.h.legalFrom(from).filter((m) => m.to === to);
        if (!legal.length) { this.h.onIllegal?.(); return false; }
        if (legal.some((m) => m.promotion)) {
          if (this.h.autoQueen()) {
            this.after(() => this.h.onMove({ from, to, promotion: 'q' }));
            return true;
          }
          const color = this.inputColor === 'w' ? COLOR.white : COLOR.black;
          this.after(() => {
            this.board.showPromotionDialog(to, color, (r) => {
              if (r.type === PROMOTION_DIALOG_RESULT_TYPE.pieceSelected) {
                this.h.onMove({ from, to, promotion: r.piece.charAt(1) });
              } else {
                this.setPosition(this.fen, false);
              }
            });
          });
          return true;
        }
        this.after(() => this.h.onMove({ from, to }));
        return true;
      }
      case INPUT_EVENT_TYPE.moveInputCanceled:
        this.clearHints();
        return undefined;
      default:
        return undefined;
    }
  }

  /** Exécute fn une fois l'animation de saisie terminée. */
  after(fn) {
    this.board.state.moveInputProcess.then(() => setTimeout(fn, 0));
  }

  addArrow(from, to, type = 'best') { this.board.addArrow({ class: `arrow-${type}` }, from, to); }
  clearArrows() { this.board.removeArrows(); }
}
