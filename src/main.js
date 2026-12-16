// Contrôleur de l'interface : écrans, partie contre l'ordinateur, réglages, statistiques.
import { initI18n, t, has, setLanguage, getLanguage, getLanguages, onLanguageChange, setSanFormatter } from './i18n.js';
import { Game, resolveColor } from './game/game.js';
import { Engine } from './engine/stockfish.js';
import { LEVELS, getLevel, humanize, MIN_THINK_MS } from './engine/levels.js';
import { BoardView, pieceSvg } from './ui/board.js';
import { icon, hydrateIcons } from './ui/icons.js';
import { feedback, configureFeedback } from './ui/feedback.js';
import * as store from './ui/store.js';
import { Chess } from '../vendor/chess.js/chess.js';
import { loadOpenings, openingsReady, identify, lookup, bookMoves, bookStats, guideFor, splitName } from './learn/openings.js';
import { explainMove } from './learn/explain.js';
import { explainOpponent } from './learn/opponent.js';
import * as lichess from './learn/lichess.js';
import { annotate, summary, SYMBOL } from './learn/review.js';
import { MOTIFS, findTactic, pvSan, detectMotif, pvGain } from './learn/tactics.js';

const APP_VERSION = '0.6.0';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const app = $('#app');
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

const S = {
  screen: 'home',
  settings: store.loadSettings(),
  game: null,
  view: null,        // demi-coup affiché en mode revue (null : position actuelle)
  orientation: 'w',
  thinking: false,
  engineState: 'idle', // idle | loading | ready | error
  recorded: false,
};
S.level = getLevel(S.settings.lastLevel).id;
S.colorChoice = ['w', 'b', 'random'].includes(S.settings.lastColor) ? S.settings.lastColor : 'w';

const engine = new Engine();   // l'adversaire (force réglée selon le niveau)
const analyst = new Engine();  // l'analyste : pleine force, juge tes coups en arrière-plan
const ANALYSIS_MS = 700;
let board = null;
const reducedMotion = () => S.settings.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches;

// ---------------------------------------------------------------- Utilitaires
let toastTimer = 0;
function toast(msg, ms = 2200) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.classList.remove('show'); setTimeout(() => (el.hidden = true), 250); }, ms);
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Notation algébrique dans la langue choisie (FR : R D T F C). */
function sanL(san) {
  const L = t('piece.letters');
  if (L.length !== 5) return san;
  const map = { K: L[0], Q: L[1], R: L[2], B: L[3], N: L[4] };
  return san.replace(/^[KQRBN]/, (c) => map[c]).replace(/=([QRBN])/, (_, c) => '=' + map[c]);
}

// ---------------------------------------------------------------- Thème
function applyTheme() {
  const th = S.settings.theme;
  const dark = th === 'dark' || (th === 'auto' && matchMedia('(prefers-color-scheme: dark)').matches);
  const theme = th === 'contrast' ? 'contrast' : dark ? 'dark' : 'light';
  document.documentElement.dataset.theme = theme;
  document.documentElement.classList.toggle('reduce-motion', reducedMotion());
  $('#meta-theme').setAttribute('content', { light: '#f4f5fb', dark: '#0e1120', contrast: '#000000' }[theme]);
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

function applyBoardStyle() {
  const style = { theme: S.settings.boardTheme, pieces: S.settings.pieces, coords: S.settings.showCoords, animate: !reducedMotion() };
  board?.setStyle(style);
  pzBoard?.setStyle(style);
}

// ---------------------------------------------------------------- Moteur
function warmEngine() {
  if (S.engineState !== 'idle') return;
  S.engineState = 'loading';
  engine.start().then(() => { S.engineState = 'ready'; renderStatus(); }, (e) => {
    console.error(e);
    S.engineState = 'error';
    renderStatus();
  });
}

// ---------------------------------------------------------------- Écrans
function show(screen) {
  S.screen = screen;
  app.dataset.screen = screen;
  closeSheet();
  if (screen === 'home') renderHome();
  if (screen === 'game') renderGame();
  if (screen === 'train') renderTrain();
  if (screen !== 'puzzle') PZ.token++;
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- Accueil
function buildLevels() {
  $('#levels').innerHTML = LEVELS.map((l, i) => `
    <button class="level" role="radio" data-level="${l.id}" aria-checked="${l.id === S.level}">
      <span class="level-dots" aria-hidden="true">${LEVELS.map((_, n) => `<i class="${n <= i ? 'on' : ''}"></i>`).join('')}</span>
      <span class="level-name">${t(`level.${l.id}.name`)}</span>
      <span class="level-elo">${t('level.elo', { elo: l.elo })}</span>
    </button>`).join('');
}
$('#levels').addEventListener('click', (e) => {
  const b = e.target.closest('.level');
  if (!b) return;
  S.level = b.dataset.level;
  S.settings.lastLevel = S.level;
  store.saveSettings(S.settings);
  feedback.tap();
  renderHome();
});
$('#colors').addEventListener('click', (e) => {
  const b = e.target.closest('.color-opt');
  if (!b) return;
  S.colorChoice = b.dataset.color;
  S.settings.lastColor = S.colorChoice;
  store.saveSettings(S.settings);
  feedback.tap();
  renderHome();
});

function colorName(c) { return t(c === 'w' ? 'color.white' : 'color.black'); }

function renderHome() {
  for (const el of $$('[data-piece]')) {
    const html = el.dataset.piece.split(' ').map((p) => pieceSvg(p[0], p[1], S.settings.pieces)).join('');
    if (el.innerHTML !== html) el.innerHTML = html;
  }
  for (const b of $$('.level')) b.setAttribute('aria-checked', b.dataset.level === S.level);
  for (const b of $$('.color-opt')) b.setAttribute('aria-checked', b.dataset.color === S.colorChoice);
  $('#level-desc').textContent = t(`level.${S.level}.desc`);
  $('#home-learn').checked = learnOn();
  const saved = S.game && !S.game.isOver ? S.game : Game.fromJSON(store.load('current'));
  const card = $('#continue-card');
  if (saved && !saved.isOver && saved.ply > 0) {
    card.hidden = false;
    $('#continue-title').textContent = t('home.continueTitle', { level: t(`level.${saved.level}.name`), color: colorName(saved.playerColor) });
    $('#continue-meta').textContent = t('home.continueMeta', { count: Math.ceil(saved.ply / 2) });
  } else card.hidden = true;
}

// ---------------------------------------------------------------- Partie
function newGame({ level = S.level, colorChoice = S.colorChoice } = {}) {
  const playerColor = resolveColor(colorChoice);
  const g = new Game({ level, playerColor, colorChoice });
  if (colorChoice === 'random') toast(t('toast.youPlay', { color: colorName(playerColor) }));
  startGame(g, { fresh: true });
}

function startGame(g, { fresh }) {
  engine.cancel();
  S.game = g;
  S.view = null;
  S.thinking = false;
  S.recorded = false;
  S.orientation = g.playerColor;
  warmEngine();
  if (fresh) engine.newGame();
  persist();
  show('game');
  board.setOrientation(S.orientation, false);
  board.setPosition(g.fen, false);
  syncBoard();
  reviewMissing(g);
  if (g.isOver) { renderGame(); return; }
  nextTurn();
}

function continueGame() {
  const g = S.game && !S.game.isOver ? S.game : Game.fromJSON(store.load('current'));
  if (g) startGame(g, { fresh: false });
}

function persist() {
  if (!S.game) return;
  if (S.game.isOver) store.remove('current');
  else store.save('current', S.game.toJSON());
}

/** Met l'échiquier en accord avec la partie (position, surlignages, saisie). */
function syncBoard({ animate = false } = {}) {
  const g = S.game;
  if (!g || !board) return;
  const live = S.view === null;
  const h = g.history();
  const ply = live ? h.length : S.view;
  const fen = live ? g.fen : g.fenAt(ply);
  board.setPosition(fen, animate);
  const last = ply > 0 ? h[ply - 1] : null;
  let check = null;
  if (live ? g.inCheck : last?.san.includes('+') || last?.san.includes('#')) {
    const turn = fen.split(' ')[1];
    check = kingSquare(fen, turn);
  }
  const hs = hintState();
  board.setMarks({ lastMove: S.settings.showLastMove && last ? last : null, check, hint: hs ? hs.move.slice(0, 2) : null });
  if (live && g.isPlayerTurn && !S.thinking) board.enableInput(g.playerColor);
  else board.disableInput();
}

function kingSquare(fen, color) {
  const rows = fen.split(' ')[0].split('/');
  const k = color === 'w' ? 'K' : 'k';
  for (let r = 0; r < 8; r++) {
    let f = 0;
    for (const ch of rows[r]) {
      if (/\d/.test(ch)) { f += Number(ch); continue; }
      if (ch === k) return 'abcdefgh'[f] + (8 - r);
      f++;
    }
  }
  return null;
}

/** Au tour de l'ordinateur ? Il joue. Partie finie ? On l'annonce. */
async function nextTurn() {
  const g = S.game;
  if (!g) return;
  if (g.isOver) { onGameOver(); return; }
  if (g.turn !== g.computerColor || S.thinking) { if (g.isPlayerTurn) evalPos(g.fen); syncBoard(); renderGame(); return; }
  S.thinking = true;
  syncBoard();
  renderGame();
  const fen = g.fen, id = g.id, t0 = performance.now();
  let mv = null;
  try { mv = await engine.bestMove(fen, g.level); } catch (e) { console.error(e); }
  if (S.game !== g || g.fen !== fen) return; // partie changée ou coup annulé entre-temps
  if (!mv) {
    S.thinking = false;
    if (S.engineState !== 'error') S.engineState = 'error';
    renderGame();
    return;
  }
  mv = humanize(g.level, g.legalMoves(), mv);
  const wait = MIN_THINK_MS - (performance.now() - t0);
  if (wait > 0) await sleep(wait);
  if (S.game !== g || g.fen !== fen || g.id !== id) return;
  S.thinking = false;
  const m = g.move(mv);
  if (!m) { renderGame(); return; }
  afterMove(m);
}

function afterMove(m) {
  const g = S.game;
  reviewMove(g, g.ply - 1, m);
  if (m.color === g.playerColor) tacticPlayed(m);
  persist();
  if (g.inCheck) feedback.check();
  else if (m.captured) feedback.capture();
  else feedback.move();
  if (S.view === null) syncBoard({ animate: true });
  renderGame();
  if (g.isOver) onGameOver();
  else if (g.turn === g.computerColor) nextTurn();
}

function onPlayerMove({ from, to, promotion }) {
  const g = S.game;
  if (!g || !g.isPlayerTurn || S.view !== null || S.thinking) { syncBoard(); return false; }
  const m = g.move({ from, to, promotion });
  if (!m) { feedback.illegal(); syncBoard(); return false; }
  afterMove(m);
  return true;
}

function undo() {
  const g = S.game;
  if (!g || !g.canUndo()) return;
  engine.cancel();
  S.thinking = false;
  S.view = null;
  g.undo();
  S.recorded = false;
  closeSheet();
  persist();
  feedback.tap();
  syncBoard({ animate: true });
  renderGame();
  nextTurn();
}

function flip() {
  S.orientation = S.orientation === 'w' ? 'b' : 'w';
  board.setOrientation(S.orientation, true);
  feedback.tap();
  renderGame();
}

function navigate(to) {
  const g = S.game;
  if (!g) return;
  const n = g.ply;
  let v = to === 'first' ? 0 : to === 'last' ? n : to === 'prev' ? (S.view ?? n) - 1 : to === 'next' ? (S.view ?? n) + 1 : to;
  v = Math.max(0, Math.min(n, v));
  S.view = v >= n ? null : v;
  syncBoard({ animate: true });
  renderGame();
}

function resign() {
  if (!S.game || S.game.isOver) return;
  engine.cancel();
  S.thinking = false;
  S.game.resign();
  persist();
  onGameOver();
}

function onGameOver() {
  const g = S.game;
  const o = g.outcome();
  if (!o) return;
  S.thinking = false;
  syncBoard();
  renderGame();
  if (!S.recorded) {
    S.recorded = true;
    store.recordEnd(g.level, o.result);
    persist();
    ({ win: feedback.win, draw: feedback.draw, loss: feedback.lose })[o.result]();
  }
  setTimeout(() => { if (S.game === g && g.isOver) openResult(); }, reducedMotion() ? 0 : 650);
}

// ---------------------------------------------------------------- Rendu de la partie
function renderGame() {
  const g = S.game;
  if (!g) return;
  $('#game-level').textContent = t(`level.${g.level}.name`);
  $('#game-sub').textContent = t('game.sub', { color: colorName(g.playerColor), elo: getLevel(g.level).elo });
  const topColor = S.orientation === 'w' ? 'b' : 'w';
  renderBar('top', topColor);
  renderBar('bottom', topColor === 'w' ? 'b' : 'w');
  $('#thinking').hidden = !S.thinking;
  renderStatus();
  renderMoves();
  $('#undo-btn').disabled = !g.canUndo();
  $('#prev-btn').disabled = (S.view ?? g.ply) <= 0;
  $('#next-btn').disabled = S.view === null;
  renderLearn();
  const hs = hintState();
  const hb = $('#hint-btn');
  hb.disabled = !(g.isPlayerTurn && S.view === null && !S.thinking);
  hb.dataset.level = hs ? hs.level : 0;
  if (hs && hs.level >= 2) { board.clearArrows(); board.addArrow(hs.move.slice(0, 2), hs.move.slice(2, 4), 'hint'); }
  const rb = $('#review-badge');
  rb.hidden = S.view === null;
  if (S.view !== null) $('#review-text').textContent = t('game.reviewing', { n: S.view, total: g.ply });
}

function renderBar(pos, color) {
  const g = S.game;
  const isPlayer = color === g.playerColor;
  const av = $(`#avatar-${pos}`);
  av.className = `avatar ${color === 'w' ? 'white' : 'black'}`;
  av.innerHTML = isPlayer ? pieceSvg(color, 'k', S.settings.pieces) : icon('cpu');
  $(`#name-${pos}`).textContent = isPlayer ? t('game.you') : t('game.computer', { level: t(`level.${g.level}.name`) });
  const mat = g.material(S.view === null ? g.fen : g.fenAt(S.view));
  const caps = mat.captured[color];
  const adv = color === 'w' ? mat.diff : -mat.diff;
  $(`#captured-${pos}`).innerHTML = caps.map((p) => pieceSvg(color === 'w' ? 'b' : 'w', p, S.settings.pieces, 'cap')).join('') + (adv > 0 ? `<b class="adv">+${adv}</b>` : '');
  $(`#bar-${pos}`).classList.toggle('to-move', S.view === null && !g.isOver && g.turn === color);
}

function renderStatus() {
  const g = S.game;
  const el = $('#status');
  if (!g || !el) return;
  let msg = '', cls = '';
  const o = g.outcome();
  if (o) {
    msg = t(`result.${o.result}`) + ' · ' + t(`reason.${o.reason}`);
    cls = o.result === 'win' ? 'good' : o.result === 'loss' ? 'bad' : '';
  } else if (S.engineState === 'error' && g.turn === g.computerColor) {
    msg = t('status.engineError'); cls = 'bad';
  } else if (S.thinking) {
    msg = S.engineState === 'loading' ? t('status.loadingEngine') : t('status.thinking');
  } else if (g.isPlayerTurn && S.view === null && (hintState() || HS.loading)) {
    msg = hintText(); cls = 'hint';
  } else if (g.isPlayerTurn) {
    msg = g.inCheck ? t('status.youInCheck') : t('status.yourTurn');
    cls = g.inCheck ? 'bad' : 'accent';
    if (learnOn() && TS.fen === g.fen && TS.tactic && !TS.mode) msg += ' · ' + t('tactic.status');
  }
  el.textContent = msg;
  el.className = `status ${cls}`;
}

function renderMoves() {
  const g = S.game;
  const h = g.history();
  const cur = S.view ?? h.length;
  let html = '';
  for (let i = 0; i < h.length; i += 2) {
    html += `<span class="mv-n">${i / 2 + 1}.</span>`;
    for (const j of [i, i + 1]) {
      if (j >= h.length) break;
      const n = learnOn() && g.notes[j];
      const sym = n && SYMBOL[n.cls] ? `<span class="sym sym-${n.cls}">${SYMBOL[n.cls]}</span>` : '';
      html += `<button class="mv${j + 1 === cur ? ' cur' : ''}" data-ply="${j + 1}">${esc(sanL(h[j].san))}${sym}</button>`;
    }
  }
  if (!h.length) html = `<span class="mv-empty">${t('game.noMoves')}</span>`;
  const el = $('#moves');
  el.innerHTML = html;
  const c = el.querySelector('.mv.cur');
  if (c) {
    // Défile la liste (et elle seule) pour garder le coup courant visible.
    const horiz = el.scrollWidth > el.clientWidth + 2;
    if (horiz) el.scrollLeft = c.offsetLeft - el.clientWidth / 2;
    else el.scrollTop = c.offsetTop - el.clientHeight / 2;
  }
}
$('#moves').addEventListener('click', (e) => {
  const b = e.target.closest('.mv');
  if (b) { feedback.tap(); navigate(Number(b.dataset.ply)); }
});


// ---------------------------------------------------------------- Mode Apprendre : ouvertures
const LS = { stats: null, statsFen: null, pending: new Set(), picked: null, adviceFen: null };
const learnOn = () => !!S.settings.learn;

function setLearn(on) {
  S.settings.learn = on;
  store.saveSettings(S.settings);
  if (on) ensureOpenings();
  $('#home-learn').checked = on;
  if (S.screen === 'game') { renderGame(); toast(t(on ? 'learn.on' : 'learn.off')); }
}
let openingsLoading = null;
function ensureOpenings() {
  if (!openingsLoading) openingsLoading = loadOpenings().then(() => { if (S.game) renderGame(); }, (e) => console.error(e));
  return openingsLoading;
}

/** Position affichée : fens après chaque coup jusqu'au demi-coup visible. */
function viewed() {
  const g = S.game;
  const h = g.history();
  const ply = S.view ?? h.length;
  return { h, ply, fen: ply ? h[ply - 1].after : g.fenAt(0), fens: h.slice(0, ply).map((m) => m.after) };
}

function reasonChips(rs, max = 3) {
  return rs.slice(0, max).map((r) => `<span class="why why-${r.tone}">${esc(t(`why.${r.k}`, r.p))}</span>`).join('');
}

/** Coups conseillés : statistiques Lichess en direct (connecté), sinon embarquées, sinon théorie locale. */
function suggestions(fen, lastMove) {
  const live = LS.statsFen === fen ? LS.stats : null;
  const st = live?.moves.length ? live : bookStats(fen);
  const c = new Chess(fen);
  let list = [], source = 'book';
  if (st && st.moves.length) {
    source = 'lichess';
    for (const m of st.moves.filter((x) => x.games > 0).slice(0, 3)) {
      let mv;
      try { mv = c.move(m.san); c.undo(); } catch { continue; }
      list.push({ san: mv.san, from: mv.from, to: mv.to, lan: mv.lan, pct: m.games / st.total, games: m.games, w: m.white / m.games, d: m.draws / m.games, b: m.black / m.games, book: !!lookup(mv.after) });
    }
  }
  if (!list.length) {
    const bm = bookMoves(fen, 3);
    const sum = bm.reduce((a, m) => a + m.weight, 0) || 1;
    list = bm.map((m) => ({ ...m, pct: m.weight / sum, book: true }));
  }
  for (const m of list) {
    m.reasons = explainMove(fen, m.san, { lastMove });
    const after = lookup(new Chess(fen).move(m.san).after);
    m.opening = after ? (guideFor(after.name, getLanguage())?.name || splitName(after.name).family) : '';
  }
  return { list, source, total: st?.total || 0 };
}

/** Ce qu'il reste à faire selon les principes (hors théorie). */
function principlesTodo(fen, color) {
  const c = new Chess(fen);
  const home = color === 'w' ? { b1: 'n', g1: 'n', c1: 'b', f1: 'b' } : { b8: 'n', g8: 'n', c8: 'b', f8: 'b' };
  const undeveloped = Object.entries(home).filter(([sq, ty]) => { const p = c.get(sq); return p && p.type === ty && p.color === color; }).map(([sq, ty]) => sanL(ty.toUpperCase()) + sq);
  const kingSq = color === 'w' ? 'e1' : 'e8';
  const k = c.get(kingSq);
  const castled = !(k && k.type === 'k' && k.color === color);
  const items = [];
  if (undeveloped.length) items.push(t('learn.todoDevelop', { pieces: undeveloped }));
  if (!castled) items.push(t('learn.todoCastle'));
  items.push(t('learn.todoCenter'));
  return items;
}

function renderLearn() {
  const el = $('#learn');
  const g = S.game;
  $('#learn-btn').setAttribute('aria-pressed', learnOn());
  if (!g || !learnOn() || !openingsReady()) {
    el.hidden = true;
    board?.clearArrows();
    board?.setLessonMarks();
    if (learnOn()) ensureOpenings();
    return;
  }
  el.hidden = false;
  const { h, ply, fen, fens } = viewed();
  const lang = getLanguage();

  // Ouverture
  const op = identify(fens);
  const gd = op && guideFor(op.name, lang);
  if (op) {
    const { family, variation } = splitName(op.name);
    $('#op-eco').textContent = op.eco;
    $('#op-name').textContent = gd?.name || family;
    $('#op-var').textContent = gd && gd.key.includes(':') ? splitName(op.name.replace(gd.key, '')).variation : variation;
    $('#op-idea').textContent = gd?.idea || '';
    $('#opening').disabled = false;
  } else {
    $('#op-eco').textContent = '·';
    $('#op-name').textContent = t(ply ? 'learn.unknownOpening' : 'learn.startPosition');
    $('#op-var').textContent = '';
    $('#op-idea').textContent = ply ? '' : t('learn.startIdea');
    $('#opening').disabled = !ply;
  }
  $('#op-idea').hidden = !$('#op-idea').textContent;

  // Retour sur le coup du joueur. En revue, si le coup suivant est le sien, on le montre
  // sur la position d'avant, avec le meilleur coup en flèche.
  const lm = $('#last-move');
  const adv = $('#advice');
  board.clearArrows();
  board.setLessonMarks();
  let mine = null;
  if (S.view !== null && h[ply] && h[ply].color === g.playerColor) mine = { m: h[ply], i: ply, ahead: true };
  else for (let i = ply - 1; i >= Math.max(0, ply - 2); i--) if (h[i].color === g.playerColor) { mine = { m: h[i], i }; break; }
  if (mine) {
    const note = g.notes[mine.i];
    const bad = note && ['inaccuracy', 'mistake', 'blunder'].includes(note.cls);
    const num = `${Math.floor(mine.i / 2) + 1}.${mine.m.color === 'b' ? '..' : ''}`;
    let tag;
    if (note) tag = `<span class="tag tag-${note.cls}">${t(`review.class.${note.cls}`)}</span>`;
    else if (isReviewing(g, mine.i)) tag = `<span class="tag tag-pending">${t('review.pending')}</span>`;
    else {
      const status = lookup(mine.m.after) ? 'book' : mine.i === 0 || lookup(mine.m.before) ? 'leftBook' : 'free';
      tag = `<span class="tag tag-${status}">${t(`learn.status.${status}`)}</span>`;
    }
    let rs = bad ? note.why : explainMove(mine.m.before, mine.m.lan, { lastMove: h[mine.i - 1] });
    if (note && note.cls === 'good' && note.best) rs = [...rs.slice(0, 2), { k: 'better', p: { move: { $san: sanOf(mine.m.before, note.best) } }, tone: 'info' }];
    const loss = bad ? `<span class="lm-loss" title="${t('review.lossTitle')}">−${Math.round(note.loss)} %</span>` : '';
    const showBtn = bad && !mine.ahead ? `<button class="lm-show" data-show="${mine.i}">${icon('eye')}<span>${t('review.show')}</span></button>` : '';
    lm.innerHTML = `<div class="lm-head"><span class="lm-label">${t(mine.ahead ? 'review.played' : 'learn.yourMove')}</span> <b>${num} ${esc(sanL(mine.m.san))}</b> ${tag}${loss}${showBtn}</div><div class="whys">${reasonChips(rs, bad ? 4 : 3)}</div>`;
    lm.hidden = false;
    if (mine.ahead && note) {
      if (note.best && note.best !== mine.m.lan) {
        board.addArrow(mine.m.from, mine.m.to, 'played');
        board.addArrow(note.best.slice(0, 2), note.best.slice(2, 4), 'best');
      } else board.addArrow(mine.m.from, mine.m.to, 'best');
    }
  } else lm.hidden = true;
  renderTheirMove(h, ply);
  if (mine?.ahead && g.notes[mine.i]) { adv.innerHTML = ''; return; }

  // Conseils pour le joueur quand c'est à lui de jouer
  const sideToMove = fen.split(' ')[1];
  if (g.isOver && S.view === null) { adv.innerHTML = ''; return; }
  if (sideToMove !== g.playerColor) {
    adv.innerHTML = S.thinking ? '' : `<p class="adv-wait">${t('learn.waitTurn')}</p>`;
    return;
  }
  if (lichess.isConnected() && LS.statsFen !== fen && !LS.pending.has(fen)) {
    LS.pending.add(fen);
    lichess.explorer(fen).then((res) => {
      LS.pending.delete(fen);
      if (res) { LS.stats = res; LS.statsFen = fen; }
      else { LS.stats = null; LS.statsFen = fen; }
      if (S.game === g && viewed().fen === fen) renderLearn();
    });
  }
  // Motif tactique disponible ? (position en cours seulement)
  const tac = S.view === null ? tacticFor(fen) : null;
  if (tac && TS.mode) { adv.innerHTML = tacticLessonHtml(tac); drawTacticMarks(tac); return; }
  const card = tac ? tacticCardHtml(tac) : '';
  if (LS.adviceFen !== fen) { LS.picked = null; LS.adviceFen = fen; }
  const { list, source, total } = suggestions(fen, h[ply - 1]);
  if (!list.length) {
    adv.innerHTML = card + `<h3>${t('learn.outOfBook')}</h3><ul class="todo">${principlesTodo(fen, g.playerColor).map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
    return;
  }
  const head = source === 'lichess' ? t('learn.lichessMoves', { count: total }) : t('learn.bookMoves');
  adv.innerHTML = card + `<h3>${head}</h3>` + list.map((m, i) => `
    <button class="adv-row${LS.picked === i ? ' picked' : ''}" data-adv="${i}">
      <span class="adv-san">${esc(sanL(m.san))}</span>
      <span class="adv-body">
        <span class="adv-meta">${m.opening ? `<span class="adv-op">${esc(m.opening)}</span>` : ''}${source === 'lichess'
          ? `<span class="wdl" title="${t('learn.wdl')}"><i class="w" style="width:${(m.w * 100).toFixed(0)}%"></i><i class="d" style="width:${(m.d * 100).toFixed(0)}%"></i><i class="b" style="width:${(m.b * 100).toFixed(0)}%"></i></span><span class="adv-pct">${Math.round(m.pct * 100)} %</span>`
          : `<span class="adv-pct">${t('learn.popular', { pct: Math.round(m.pct * 100) })}</span>`}</span>
        <span class="whys">${reasonChips(m.reasons)}</span>
      </span>
    </button>`).join('');
  list.forEach((m, i) => {
    if (LS.picked === null || LS.picked === i) board.addArrow(m.from, m.to, LS.picked === i ? 'pick' : i === 0 ? 'best' : 'alt');
  });
}
/**
 * Le coup de l'adversaire, s'il est le dernier joué sur l'échiquier : son verdict, l'ouverture
 * qu'il choisit (et son plan), sa menace et ses idées.
 */
function renderTheirMove(h, ply) {
  const g = S.game;
  const el = $('#their-move');
  const m = h[ply - 1];
  if (!m || m.color === g.playerColor) { el.hidden = true; return; }
  const i = ply - 1;
  const note = g.notes[i];
  const bad = note && ['inaccuracy', 'mistake', 'blunder'].includes(note.cls);
  const num = `${Math.floor(i / 2) + 1}.${m.color === 'b' ? '..' : ''}`;
  const now = lookup(m.after);
  let tag;
  if (note) tag = `<span class="tag tag-${note.cls}">${t(`review.class.${note.cls}`)}</span>`;
  else if (isReviewing(g, i)) tag = `<span class="tag tag-pending">${t('review.pending')}</span>`;
  else tag = `<span class="tag tag-${now ? 'book' : 'free'}">${t(`learn.status.${now ? 'book' : 'free'}`)}</span>`;

  // Ouverture choisie par ce coup : nom et plan de son camp, quand il entre dans une nouvelle famille.
  let opening = '';
  if (now) {
    const lang = getLanguage();
    const gd = guideFor(now.name, lang);
    const name = gd?.name || splitName(now.name).family;
    const prev = i > 0 && lookup(m.before);
    const prevName = prev ? (guideFor(prev.name, lang)?.name || splitName(prev.name).family) : null;
    if (name !== prevName) {
      const plan = gd?.[m.color === 'w' ? 'white' : 'black']?.[0];
      opening = `<p class="tm-op">${t('learn.theirOpening', { name })}${plan ? ` <span class="tm-plan">${esc(t('learn.theirPlan', { plan }))}</span>` : ''}</p>`;
    }
  }

  let rs = explainOpponent(m.before, m.lan, { lastMove: h[i - 1] });
  if (bad) {
    // En direct, on ne dévoile pas la punition : le joueur la cherche (bouton Indice au besoin).
    rs = S.view === null
      ? [{ k: 'theirMistake', p: {}, tone: 'good' }, ...rs.filter((r) => r.tone === 'warn').slice(0, 1)]
      : note.why.filter((r) => r.k !== 'missedMotif');
  }
  el.innerHTML = `<div class="lm-head"><span class="lm-label">${t('learn.theirMove')}</span> <b>${num} ${esc(sanL(m.san))}</b> ${tag}</div>${opening}<div class="whys">${reasonChips(rs, 3)}</div>`;
  el.hidden = false;
}

$('#advice').addEventListener('click', (e) => {
  const tb = e.target.closest('[data-tac]');
  if (tb) { onTacticAction(tb.dataset.tac, tb); return; }
  const b = e.target.closest('[data-adv]');
  if (!b) return;
  const i = Number(b.dataset.adv);
  LS.picked = LS.picked === i ? null : i;
  feedback.tap();
  renderLearn();
});
$('#last-move').addEventListener('click', (e) => {
  const b = e.target.closest('[data-show]');
  if (b) { feedback.tap(); navigate(Number(b.dataset.show)); }
});
$('#home-learn').addEventListener('change', (e) => setLearn(e.target.checked));

/** SAN d'un coup UCI dans une position. */
function sanOf(fen, uci) {
  try { return new Chess(fen).move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }).san; } catch { return uci; }
}

// ---------------------------------------------------------------- Retour sur les coups (Stockfish en arrière-plan)
const evals = new Map(); // position → Promise<{ move, cp, mate, pv } | null>
function evalPos(fen) {
  const key = fen.split(' ').slice(0, 4).join(' ');
  if (evals.has(key)) return evals.get(key);
  const c = new Chess(fen);
  let p;
  if (c.isCheckmate()) p = Promise.resolve({ move: null, cp: null, mate: 0, pv: [] });
  else if (c.isStalemate() || c.isInsufficientMaterial()) p = Promise.resolve({ move: null, cp: 0, mate: null, pv: [] });
  else {
    p = analyst.analyse(fen, { movetime: ANALYSIS_MS, multipv: 3 }).then((ls) => {
      const l = ls && ls[0];
      if (!l || !l.move) return null;
      const lines = ls.filter((x) => x.move).map((x) => ({ move: x.move, cp: x.cp, mate: x.mate, pv: x.pv.slice(0, 8) }));
      return { move: l.move, cp: l.cp, mate: l.mate, pv: l.pv.slice(0, 8), lines };
    }, () => null);
    p.then((r) => { if (!r) evals.delete(key); });
  }
  evals.set(key, p);
  if (evals.size > 300) evals.delete(evals.keys().next().value);
  return p;
}

const reviewing = new Set(); // « idPartie:demiCoup » en cours d'analyse
const isReviewing = (g, i) => reviewing.has(`${g.id}:${i}`);
const reviewPending = (g) => [...reviewing].some((k) => k.startsWith(g.id + ':'));

/** Analyse le coup n° i (du joueur ou de l'adversaire) et range le verdict dans la partie. */
async function reviewMove(g, i, m) {
  const key = `${g.id}:${i}`;
  if (g.notes[i] || reviewing.has(key)) return;
  reviewing.add(key);
  try {
    await ensureOpenings().catch(() => {});
    const [b, a] = await Promise.all([evalPos(m.before), evalPos(m.after)]);
    const cur = g.history()[i];
    if (b && a && cur && cur.lan === m.lan && cur.before === m.before) {
      const isBook = !!lookup(m.after) && (i < 2 || !!lookup(m.before));
      const n = annotate(m.before, m.lan, b, a, { isBook });
      n.bestPv = n.bestPv.slice(0, 6); n.replyPv = n.replyPv.slice(0, 6);
      n.loss = Math.round(n.loss * 10) / 10;
      g.notes[i] = n;
    }
  } finally {
    reviewing.delete(key);
  }
  if (S.game !== g) return;
  if (!g.isOver) persist();
  renderGame();
  refreshResultReview(g);
}

/** Analyse les coups qui n'ont pas encore de verdict (partie reprise). */
function reviewMissing(g) {
  g.history().forEach((m, i) => { if (!g.notes[i]) reviewMove(g, i, m); });
}

// ---------------------------------------------------------------- Motifs tactiques
// Comme les techniques du Sudoku : « Trouve-la » (avec indices) ou « Montre-moi » en 3 temps
// (motif, raisonnement, conséquence). La maîtrise monte quand tu trouves le motif seul.
const TS = { fen: null, tactic: undefined, mode: null, step: 1, hint: 0, played: null };
function tacticFor(fen) {
  if (TS.fen !== fen) Object.assign(TS, { fen, tactic: undefined, mode: null, step: 1, hint: 0 });
  if (TS.tactic === undefined) {
    TS.tactic = null;
    const g = S.game;
    evalPos(fen).then((r) => {
      if (TS.fen !== fen) return;
      TS.tactic = r ? findTactic(fen, r.lines || [r]) : null;
      if (TS.tactic && S.game === g && g.fen === fen) { renderLearn(); renderStatus(); }
    });
  }
  return TS.tactic;
}

function loadMastery() { return store.load('mastery', {}); }
function bumpMastery(motif, field) {
  const m = loadMastery();
  m[motif] ||= { seen: 0, applied: 0, found: 0 };
  m[motif][field]++;
  store.save('mastery', m);
}
function stars(motif, m = loadMastery()) {
  const f = m[motif]?.found || 0;
  const n = f >= 6 ? 3 : f >= 3 ? 2 : f >= 1 ? 1 : 0;
  return `<span class="stars" role="img" aria-label="${t('motif.mastery', { n })}">${[0, 1, 2].map((k) => `<i class="${k < n ? 'on' : ''}"></i>`).join('')}</span>`;
}

const pieceAt = (x) => `${t(`piece.${x.type}`)} ${x.sq}`;
function tacticParams(tac) {
  const [front, behind] = tac.targets;
  return {
    move: { $san: tac.san }, piece: { $t: `piece.${tac.piece}` }, sq: tac.from,
    targets: tac.targets.map(pieceAt), front: front ? pieceAt(front) : '', behind: behind ? pieceAt(behind) : '',
    slider: tac.slider ? pieceAt(tac.slider) : '',
  };
}
function tacticCardHtml(tac) {
  return `<div class="tac-card">
    <div class="tac-head">${icon('bolt')}<span>${t('tactic.available', { motif: { $t: `motif.${tac.motif}.name` } })}</span>${stars(tac.motif)}
      <button class="icon-btn" data-tac="sheet" aria-label="${t('motif.title')}">${icon('book')}</button></div>
    <div class="tac-actions">
      <button class="btn btn-primary" data-tac="find">${icon('target')} ${t('tactic.find')}</button>
      <button class="btn btn-ghost" data-tac="show">${icon('eye')} ${t('tactic.show')}</button>
    </div></div>`;
}
function tacticLessonHtml(tac, st = TS) {
  const p = tacticParams(tac);
  const name = esc(t(`motif.${tac.motif}.name`));
  const head = `<div class="tac-head">${icon('bolt')}<span>${name}</span>${stars(tac.motif)}<button class="icon-btn" data-tac="close" aria-label="${t('common.close')}">${icon('close')}</button></div>`;
  if (st.mode === 'find') {
    const hintLabel = [t('tactic.hint1'), t('tactic.hint2'), t('tactic.hint3')][Math.min(st.hint, 2)];
    return `<div class="tac-card">${head}
      <p class="lesson-text">${esc(t(`motif.${tac.motif}.find`))}</p>
      <p class="muted small">${esc(t(`motif.${tac.motif}.idea`))}</p>
      ${st.hint ? `<p class="legend"><i class="lg-target"></i> ${t('tactic.legendTarget')}${st.hint >= 2 ? ` <i class="lg-focus"></i> ${t('tactic.legendPiece')}` : ''}</p>` : ''}
      <div class="tac-actions"><button class="btn btn-ghost" data-tac="hint">${icon('bulb')} ${hintLabel}</button></div></div>`;
  }
  const steps = [t('tactic.step1'), t('tactic.step2'), t('tactic.step3')];
  let body;
  if (st.step === 1) body = tac.generic ? t(`motif.${tac.motif}.idea`) : t(`motif.${tac.motif}.step1`, p);
  else if (st.step === 2) body = (tac.generic ? t('puzzle.genericStep2', p) : t(`motif.${tac.motif}.step2${tac.motif === 'pin' && tac.absolute ? 'Abs' : ''}`, p)) + (tac.check ? ' ' + t('tactic.check') : '');
  else {
    const line = pvSan(st.fen, tac.pv).map((m, i) => (m.color === 'w' ? `${m.moveNo}. ` : i === 0 ? `${m.moveNo}… ` : '') + sanL(m.san)).join(' ');
    body = t('tactic.conseq', { line }) + ' ' + (tac.mate ? t('tactic.mate') : tac.gain >= 1 ? t('tactic.gain', { count: tac.gain }) : t('puzzle.advantage'));
  }
  const legend = st.step === 1 ? `<i class="lg-target"></i> ${t('tactic.legendTarget')}${tac.motif === 'discovery' ? ` <i class="lg-focus"></i> ${t('tactic.legendPiece')}` : ''}`
    : `<i class="lg-move"></i> ${t('tactic.legendMove')} <i class="lg-target"></i> ${t('tactic.legendTarget')}`;
  return `<div class="tac-card">${head}
    <ol class="stepper">${steps.map((x, k) => `<li class="${k + 1 === st.step ? 'on' : k + 1 < st.step ? 'done' : ''}"><button data-tac="step" data-v="${k + 1}">${k + 1}. ${x}</button></li>`).join('')}</ol>
    <p class="lesson-text${st.step === 3 ? ' conseq' : ''}">${esc(body.charAt(0).toUpperCase() + body.slice(1))}</p>
    <p class="legend">${legend}</p>
    <div class="tac-actions">
      <button class="btn btn-ghost" data-tac="step" data-v="${st.step - 1}" ${st.step > 1 ? '' : 'disabled'}>${icon('back')} ${t('common.previous')}</button>
      ${st.step < 3 ? `<button class="btn btn-primary" data-tac="step" data-v="${st.step + 1}">${t('common.next')} ${icon('next')}</button>`
        : `<button class="btn btn-primary" data-tac="play">${icon('check')} ${t('tactic.play')}</button>`}
    </div></div>`;
}
function drawTacticMarks(tac, st = TS, bd = board) {
  const targets = tac.targets.map((x) => x.sq);
  if (st.mode === 'find') {
    bd.setLessonMarks({ targets: st.hint >= 1 ? targets : [], focus: st.hint >= 2 ? [tac.from] : [] });
    return;
  }
  if (st.step === 1) { bd.setLessonMarks({ targets, focus: tac.slider ? [tac.slider.sq] : [] }); return; }
  bd.setLessonMarks({ targets, focus: [tac.from] });
  bd.addArrow(tac.from, tac.to, 'best');
  if (st.step === 2) {
    if (tac.motif === 'discovery') bd.addArrow(tac.slider.sq, tac.targets[0].sq, 'alt');
    else if (tac.motif === 'fork') for (const x of tac.targets) bd.addArrow(tac.to, x.sq, 'alt');
    else bd.addArrow(tac.to, tac.targets[tac.targets.length - 1].sq, 'alt');
  }
}
function onTacticAction(a, b) {
  const tac = TS.tactic;
  feedback.tap();
  if (a === 'sheet') { openMotifsSheet(); return; }
  if (!tac) return;
  if (a === 'find') { TS.mode = 'find'; TS.hint = 0; }
  if (a === 'show') { TS.mode = 'show'; TS.step = 1; bumpMastery(tac.motif, 'seen'); }
  if (a === 'close') TS.mode = null;
  if (a === 'step') TS.step = Math.max(1, Math.min(3, Number(b.dataset.v)));
  if (a === 'hint') {
    if (TS.hint >= 2) { TS.mode = 'show'; TS.step = 2; bumpMastery(tac.motif, 'seen'); }
    else TS.hint++;
  }
  if (a === 'play') {
    TS.played = 'show';
    onPlayerMove({ from: tac.from, to: tac.to, promotion: tac.move[4] });
    return;
  }
  renderLearn();
}
/** Le joueur vient de jouer : a-t-il trouvé le motif ? */
function tacticPlayed(m) {
  const tac = TS.tactic;
  if (!tac || TS.fen !== m.before || !learnOn()) { TS.played = null; return; }
  const name = { $t: `motif.${tac.motif}.name` };
  if (m.lan === tac.move) {
    if (TS.played === 'show' || TS.mode === 'show' || TS.hint >= 2) bumpMastery(tac.motif, 'applied');
    else { bumpMastery(tac.motif, 'found'); toast(t('tactic.found', { motif: name })); }
  } else if (TS.mode) toast(t('tactic.missed', { motif: name }));
  TS.played = null;
}

function openMotifsSheet() {
  const m = loadMastery();
  openSheet(`
    ${sheetHead(t('motif.title'))}
    <p class="muted">${t('motif.intro')}</p>
    ${MOTIFS.map((k) => `<section class="motif">
      <h3>${esc(t(`motif.${k}.name`))}${stars(k, m)}</h3>
      <p>${esc(t(`motif.${k}.idea`))}</p>
      <p><b>${t('motif.spotLabel')}</b> ${esc(t(`motif.${k}.spot`))}</p>
      <p class="muted">${t('motif.stats', { seen: m[k]?.seen || 0, applied: m[k]?.applied || 0, found: m[k]?.found || 0 })}</p>
    </section>`).join('')}
    <button class="btn btn-primary btn-wide" data-sheet="train">${icon('target')} ${t('train.go')}</button>`, {
    onAction: (a) => { if (a === 'close') closeSheet(true); if (a === 'train') openTrain(); }, kind: 'lesson' });
}

// ---------------------------------------------------------------- Entraînement : leçons et exercices
// 40 exercices par motif, tirés de la base de problèmes Lichess (domaine public), du plus
// facile au plus difficile. En ligne, Lichess en fournit d'autres une fois tout réussi.
const ANGLE = { fork: 'fork', pin: 'pin', skewer: 'skewer', discovery: 'discoveredAttack' };
let pzBoard = null;
let PZD = null;
let pzLoading = null;
function ensurePuzzles() {
  pzLoading ||= fetch(new URL('../data/puzzles.json', import.meta.url)).then((r) => r.json()).then((d) => (PZD = d));
  return pzLoading.catch(() => { pzLoading = null; return null; });
}
const loadPz = () => store.load('puzzles', {});
function pzRecord(motif, id, field) {
  const all = loadPz();
  const m = (all[motif] ||= { solved: [], failed: [] });
  if (!m[field].includes(id)) m[field].push(id);
  if (field === 'solved') m.failed = m.failed.filter((x) => x !== id);
  store.save('puzzles', all);
}

function openTrain() {
  show('train');
  ensurePuzzles().then(() => { if (S.screen === 'train') renderTrain(); });
}
function renderTrain() {
  const m = loadMastery();
  const pz = loadPz();
  $('#train-list').innerHTML = `<p class="train-intro">${t('train.intro')}</p>` + MOTIFS.map((k) => {
    const solved = (pz[k]?.solved || []).filter((id) => !PZD || PZD[k].some((a) => a[0] === id)).length;
    const total = PZD?.[k]?.length || 40;
    return `<div class="train-row">
      <h3>${icon('bolt')} ${esc(t(`motif.${k}.name`))}${stars(k, m)}</h3>
      <p>${esc(t(`motif.${k}.idea`))}</p>
      <div class="progress" aria-hidden="true"><i style="width:${Math.round((solved / total) * 100)}%"></i></div>
      <span class="train-meta">${t('train.progress', { solved, total })}</span>
      <div class="train-actions">
        <button class="btn btn-ghost" data-train="lesson" data-m="${k}">${icon('book')} ${t('train.lesson')}</button>
        <button class="btn btn-primary" data-train="go" data-m="${k}">${icon('target')} ${t('train.exercises')}</button>
      </div></div>`;
  }).join('') + `<p class="muted small">${t('train.source')}</p>`;
}
$('#train-list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-train]');
  if (!b) return;
  feedback.tap();
  if (b.dataset.train === 'lesson') openLessonSheet(b.dataset.m);
  else startPuzzle(b.dataset.m);
});

function openLessonSheet(k) {
  openSheet(`
    ${sheetHead(`${icon('bolt')} ${esc(t(`motif.${k}.name`))}`)}
    <div class="lesson">
      <p>${esc(t(`motif.${k}.idea`))}</p>
      <h3>${t('motif.spotLabel')}</h3><p>${esc(t(`motif.${k}.spot`))}</p>
      <div class="tip">${icon('bulb')}<p>${esc(t(`lesson.${k}`))}</p></div>
    </div>
    <div class="sheet-actions">
      <button class="btn btn-primary btn-wide" data-sheet="example">${icon('eye')} <span>${t('train.example')}</span></button>
      <button class="btn btn-ghost btn-wide" data-sheet="go">${icon('target')} <span>${t('train.exercises')}</span></button>
    </div>`, {
    kind: 'lesson',
    onAction: (a) => {
      if (a === 'close') closeSheet(true);
      if (a === 'example') { closeSheet(); startPuzzle(k, { lesson: true }); }
      if (a === 'go') { closeSheet(); startPuzzle(k); }
    },
  });
}

const PZ = { motif: null, p: null, c: null, k: 0, mistakes: 0, hint: 0, helped: false, mode: null, step: 1, done: false, lesson: false, token: 0, msg: null, player: 'w', note: null };
const toPuzzle = (a) => ({ id: a[0], fen: a[1], moves: a[2].split(' '), rating: a[3] });

async function startPuzzle(motif, { lesson = false, puzzle = null } = {}) {
  const tok = ++PZ.token;
  const data = await ensurePuzzles();
  const list = data?.[motif] || [];
  let p = puzzle, note = null;
  if (!p && lesson && list.length) p = toPuzzle(list[0]);
  if (!p) {
    const solved = new Set(loadPz()[motif]?.solved || []);
    const next = list.find((a) => !solved.has(a[0]) && a[0] !== PZ.p?.id);
    if (next) p = toPuzzle(next);
  }
  if (!p && navigator.onLine) { p = await lichess.puzzle(ANGLE[motif], { Chess }); if (p) note = 'online'; }
  if (!p && list.length) { p = toPuzzle(list[Math.floor(Math.random() * list.length)]); note = 'allDone'; }
  if (tok !== PZ.token) return;
  if (!p) { toast(t('puzzle.none')); return; }
  const c = new Chess(p.fen);
  Object.assign(PZ, { motif, p, c, k: 0, mistakes: 0, hint: 0, helped: lesson, mode: null, step: 1, done: false, lesson, msg: null, note, player: c.turn() === 'w' ? 'b' : 'w' });
  show('puzzle');
  pzBoard.setOrientation(PZ.player, false);
  pzBoard.setPosition(p.fen, false);
  pzBoard.setMarks({});
  renderPuzzle();
  await sleep(reducedMotion() ? 150 : 700);
  if (tok !== PZ.token) return;
  pzPlay(p.moves[0]);
  if (lesson) { PZ.mode = 'show'; PZ.step = 1; bumpMastery(motif, 'seen'); }
  renderPuzzle();
}

function pzPlay(uci) {
  let m;
  try { m = PZ.c.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); } catch { return null; }
  PZ.k++;
  pzBoard.setPosition(PZ.c.fen(), true);
  pzBoard.setMarks({ lastMove: m, check: PZ.c.inCheck() ? kingSquare(PZ.c.fen(), PZ.c.turn()) : null });
  if (PZ.c.inCheck()) feedback.check(); else if (m.captured) feedback.capture(); else feedback.move();
  return m;
}

const pzMyTurn = () => PZ.c && !PZ.done && PZ.k > 0 && PZ.c.turn() === PZ.player;

function onPzMove({ from, to, promotion }) {
  if (!pzMyTurn()) { pzBoard.setPosition(PZ.c.fen(), false); return; }
  const exp = PZ.p.moves[PZ.k];
  const uci = from + to + (promotion || '');
  let ok = uci === exp || (exp.length === 4 && uci.slice(0, 4) === exp);
  if (!ok) { // Tout mat est accepté, comme sur Lichess.
    const c2 = new Chess(PZ.c.fen());
    try { c2.move({ from, to, promotion }); ok = c2.isCheckmate(); } catch { ok = false; }
  }
  if (!ok) {
    PZ.mistakes++;
    PZ.msg = 'wrong';
    feedback.illegal();
    pzBoard.setPosition(PZ.c.fen(), true);
    renderPuzzle();
    return;
  }
  pzPlay(ok === true && uci !== exp && uci.slice(0, 4) !== exp ? uci : exp);
  PZ.msg = 'good';
  PZ.hint = 0;
  PZ.mode = null;
  if (PZ.k >= PZ.p.moves.length || PZ.c.isGameOver()) { pzSolved(); return; }
  renderPuzzle();
  const tok = PZ.token;
  setTimeout(() => {
    if (tok !== PZ.token || PZ.done) return;
    pzPlay(PZ.p.moves[PZ.k]);
    if (PZ.lesson) { PZ.mode = 'show'; PZ.step = 2; }
    renderPuzzle();
  }, reducedMotion() ? 150 : 500);
}

function pzSolved() {
  PZ.done = true;
  const clean = !PZ.mistakes && !PZ.helped;
  if (!PZ.lesson) {
    if (PZ.note !== 'online' || clean) pzRecord(PZ.motif, PZ.p.id, clean ? 'solved' : 'failed');
    bumpMastery(PZ.motif, clean ? 'found' : 'applied');
  }
  feedback.win();
  renderPuzzle();
}

/** La tactique à expliquer depuis la position courante de l'exercice. */
function pzTactic() {
  if (!PZ.c || PZ.k >= PZ.p.moves.length) return null;
  const fen = PZ.c.fen();
  const line = PZ.p.moves.slice(PZ.k);
  const c = new Chess(fen);
  let mv;
  try { mv = c.move({ from: line[0].slice(0, 2), to: line[0].slice(2, 4), promotion: line[0][4] }); } catch { return null; }
  const d = detectMotif(fen, line[0]);
  const end = new Chess(fen);
  for (const u of line) { try { end.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch { break; } }
  const base = d || { motif: PZ.motif, move: line[0], san: mv.san, from: mv.from, to: mv.to, piece: mv.piece, check: c.inCheck(), targets: [], line: [], generic: true };
  return { ...base, pv: line.slice(0, 6), gain: pvGain(fen, line), mate: end.isCheckmate() ? Math.ceil(line.length / 2) : null };
}

function renderPuzzle() {
  if (!PZ.p || !pzBoard) return;
  const colorName2 = colorName(PZ.player);
  $('#pz-title').textContent = t(`motif.${PZ.motif}.name`);
  $('#pz-sub').textContent = PZ.lesson ? t('puzzle.lessonSub') : t('puzzle.sub', { rating: PZ.p.rating, color: colorName2 });
  const st = $('#pz-status');
  const mine = pzMyTurn();
  let msg = '', cls = '';
  if (PZ.done) { msg = PZ.lesson ? t('puzzle.lessonDone') : !PZ.mistakes && !PZ.helped ? t('puzzle.solved') : t('puzzle.solvedHelp'); cls = 'good'; }
  else if (!mine) msg = PZ.k === 0 ? t('puzzle.watch') : '';
  else if (PZ.msg === 'wrong') { msg = t('puzzle.wrong'); cls = 'bad'; }
  else if (PZ.msg === 'good') { msg = t('puzzle.good'); cls = 'good'; }
  else { msg = t('puzzle.yourMove', { color: colorName2 }); cls = 'accent'; }
  st.textContent = msg;
  st.className = `status ${cls}`;

  const panel = $('#pz-panel');
  pzBoard.clearArrows();
  pzBoard.setLessonMarks();
  const tac = mine ? pzTactic() : null;
  const link = PZ.p.id ? `<a href="https://lichess.org/training/${encodeURIComponent(PZ.p.id)}" target="_blank" rel="noopener">${t('puzzle.lichessLink')}</a>` : '';
  const info = `<div class="pz-info">${PZ.note ? `<span class="tag tag-free">${t(`puzzle.${PZ.note}`)}</span>` : ''}${PZ.mistakes ? `<span>${t('puzzle.mistakes', { count: PZ.mistakes })}</span>` : ''}${link}</div>`;
  if (PZ.done) {
    panel.innerHTML = `<div class="pz-result">
      ${info}
      <button class="btn btn-primary" data-pz="next">${icon('next')} ${PZ.lesson ? t('train.exercises') : t('puzzle.next')}</button>
      ${PZ.lesson ? '' : `<button class="btn btn-ghost" data-pz="retry">${icon('restart')} ${t('puzzle.retry')}</button>`}
      <button class="btn btn-ghost" data-pz="train">${icon('back')} ${t('puzzle.back')}</button></div>`;
  } else if (tac && PZ.mode === 'show') {
    const sst = { mode: 'show', step: PZ.step, hint: 0, fen: PZ.c.fen() };
    panel.innerHTML = tacticLessonHtml(tac, sst) + info;
    drawTacticMarks(tac, sst, pzBoard);
  } else {
    panel.innerHTML = `<div class="tac-card"><div class="tac-head">${icon('bolt')}<span>${esc(t(`motif.${PZ.motif}.name`))}</span>${stars(PZ.motif)}</div>
      <p class="lesson-text">${esc(t(`motif.${PZ.motif}.find`))}</p>
      ${PZ.hint ? `<p class="legend"><i class="lg-target"></i> ${t('tactic.legendTarget')}${PZ.hint >= 2 ? ` <i class="lg-focus"></i> ${t('tactic.legendPiece')}` : ''}</p>` : ''}</div>${info}`;
    if (tac && PZ.hint) pzBoard.setLessonMarks({ targets: tac.targets.map((x) => x.sq), focus: PZ.hint >= 2 || !tac.targets.length ? [tac.from] : [] });
  }
  $('#pz-hint').disabled = !mine;
  $('#pz-hint').dataset.level = PZ.hint;
  $('#pz-solution').disabled = !mine || PZ.mode === 'show';
  $('#pz-retry').disabled = PZ.k === 0 || PZ.lesson;
  if (mine) pzBoard.enableInput(PZ.player); else pzBoard.disableInput();
}

function pzHint() {
  if (!pzMyTurn()) return;
  feedback.tap();
  PZ.helped = true;
  if (PZ.hint >= 2) { pzSolution(); return; }
  PZ.hint++;
  renderPuzzle();
}
function pzSolution() {
  if (!pzMyTurn()) return;
  PZ.helped = true;
  PZ.mode = 'show';
  PZ.step = 1;
  bumpMastery(PZ.motif, 'seen');
  renderPuzzle();
}
$('#pz-panel').addEventListener('click', (e) => {
  const tb = e.target.closest('[data-tac]');
  if (tb) {
    feedback.tap();
    const a = tb.dataset.tac;
    if (a === 'step') PZ.step = Math.max(1, Math.min(3, Number(tb.dataset.v)));
    if (a === 'close') PZ.mode = null;
    if (a === 'play') { const tac = pzTactic(); if (tac) onPzMove({ from: tac.from, to: tac.to, promotion: tac.move[4] }); return; }
    renderPuzzle();
    return;
  }
  const b = e.target.closest('[data-pz]');
  if (!b) return;
  feedback.tap();
  const a = b.dataset.pz;
  if (a === 'next') startPuzzle(PZ.motif);
  if (a === 'retry') startPuzzle(PZ.motif, { puzzle: PZ.p });
  if (a === 'train') openTrain();
});

// ---------------------------------------------------------------- Indice progressif
// 1er appui : la pièce à jouer ; 2e : la flèche du coup ; 3e : pourquoi.
const HS = { fen: null, level: 0, move: null, loading: false };
function hintState() {
  const g = S.game;
  return g && S.view === null && g.isPlayerTurn && HS.fen === g.fen && HS.level > 0 && HS.move ? HS : null;
}
async function hint() {
  const g = S.game;
  if (!g || !g.isPlayerTurn || S.view !== null || S.thinking || HS.loading) return;
  const fen = g.fen;
  if (HS.fen !== fen) Object.assign(HS, { fen, level: 0, move: null });
  if (HS.level >= 3) { toast(t('hint.max')); return; }
  feedback.tap();
  if (!HS.move) {
    HS.loading = true;
    renderStatus();
    const r = await evalPos(fen);
    HS.loading = false;
    if (S.game !== g || g.fen !== fen) return;
    if (!r?.move) { toast(t('hint.none')); renderStatus(); return; }
    HS.move = r.move;
  }
  if (HS.level === 0) { g.hints++; persist(); }
  HS.level++;
  syncBoard();
  renderGame();
}
function hintText() {
  if (HS.loading) return t('hint.thinking');
  const fen = S.game.fen, mv = HS.move;
  const piece = new Chess(fen).get(mv.slice(0, 2));
  if (HS.level === 1) return t('hint.piece', { piece: { $t: `piece.${piece?.type || 'p'}` }, sq: mv.slice(0, 2) });
  const san = { $san: sanOf(fen, mv) };
  if (HS.level === 2) return t('hint.move', { move: san });
  const rs = explainMove(fen, mv).filter((r) => r.tone !== 'warn').slice(0, 2);
  return t('hint.why', { move: san, why: rs.map((r) => t(`why.${r.k}`, r.p)).join(' ') || t('why.flexible') });
}

function openOpeningSheet() {
  const { h, fens } = viewed();
  const op = identify(fens);
  if (!op) return;
  const gd = guideFor(op.name, getLanguage());
  const line = h.slice(0, op.ply).map((m, i) => (i % 2 === 0 ? `${i / 2 + 1}.` : '') + sanL(m.san)).join(' ');
  const list = (arr) => `<ul>${arr.map((x) => `<li>${esc(x)}</li>`).join('')}</ul>`;
  openSheet(`
    ${sheetHead(`<span class="eco">${esc(op.eco)}</span> ${esc(gd?.name || splitName(op.name).family)}`)}
    <p class="op-full">${esc(op.name)}</p>
    <p class="op-line">${esc(line)}</p>
    ${gd ? `
      <div class="lesson">
        <h3>${t('learn.idea')}</h3><p>${esc(gd.idea)}</p>
        <h3>${t('learn.whitePlans')}</h3>${list(gd.white)}
        <h3>${t('learn.blackPlans')}</h3>${list(gd.black)}
        <div class="tip">${icon('bulb')}<p>${esc(gd.tip)}</p></div>
      </div>` : `<p class="muted">${t('learn.noGuide')}</p>`}
    <p class="muted small">${t('learn.namesNote')}</p>`, { onAction: (a) => a === 'close' && closeSheet(true), kind: 'lesson' });
}

// ---------------------------------------------------------------- Feuilles
function openSheet(html, { onAction = null, onClose = null, kind = '', dismissable = true } = {}) {
  const sheet = $('#sheet'), sc = $('#scrim');
  $('#sheet-content').innerHTML = html;
  hydrateIcons(sheet);
  sheet.dataset.kind = kind;
  sheet.hidden = false;
  sc.hidden = false;
  requestAnimationFrame(() => { sheet.classList.add('open'); sc.classList.add('open'); });
  S.sheetAction = onAction;
  S.sheetClose = onClose;
  S.sheetDismissable = dismissable;
  const first = sheet.querySelector('button, input, select');
  setTimeout(() => first?.focus({ preventScroll: true }), 60);
}
const sheetOpen = () => $('#sheet').classList.contains('open');
function closeSheet(fromUser = false) {
  const sheet = $('#sheet'), sc = $('#scrim');
  if (!sheetOpen()) return;
  if (fromUser && !S.sheetDismissable) return;
  sheet.classList.remove('open'); sc.classList.remove('open');
  const cb = S.sheetClose;
  S.sheetClose = null; S.sheetAction = null;
  setTimeout(() => { if (!sheet.classList.contains('open')) { sheet.hidden = true; sc.hidden = true; } }, 220);
  if (fromUser && cb) cb();
}
$('#scrim').addEventListener('click', () => closeSheet(true));
$('#sheet').addEventListener('click', (e) => {
  const b = e.target.closest('[data-sheet]');
  if (b && S.sheetAction) S.sheetAction(b.dataset.sheet, b);
});
const sheetHead = (title) => `<div class="sheet-head"><h2 id="sheet-title">${title}</h2><button class="icon-btn" data-sheet="close" aria-label="${t('common.close')}">${icon('close')}</button></div>`;

function openResult() {
  const g = S.game;
  const o = g.outcome();
  if (!o) return;
  const badge = { win: 'trophy', draw: 'handshake', loss: 'flag' }[o.result];
  const stats = store.levelStats(store.loadStats(), g.level);
  openSheet(`
    <div class="result">
      <div class="result-badge ${o.result}">${icon(badge)}</div>
      <h2 id="sheet-title">${t(`result.${o.result}`)}</h2>
      <p class="result-sub">${t(`reason.${o.reason}Long`)}</p>
      <div class="tiles">
        <div class="tile"><span class="tile-v">${Math.ceil(g.ply / 2)}</span><span class="tile-l">${t('result.moves')}</span></div>
        <div class="tile"><span class="tile-v">${stats.won}/${stats.played}</span><span class="tile-l">${t('result.wins', { level: t(`level.${g.level}.name`) })}</span></div>
        <div class="tile"><span class="tile-v">${stats.streak}</span><span class="tile-l">${t('result.streak')}</span></div>
      </div>
      <div class="review-sum" id="review-sum">${reviewSumHtml(g)}</div>
      <div class="sheet-actions">
        <button class="btn btn-primary btn-wide" data-sheet="again">${icon('restart')} <span>${t('result.again')}</span></button>
        <div class="sheet-actions row">
          ${g.canUndo() && o.reason !== 'resign' ? `<button class="btn btn-ghost" data-sheet="undo">${icon('undo')} <span>${t('tool.undo')}</span></button>` : ''}
          <button class="btn btn-ghost" data-sheet="review">${icon('eye')} <span>${t('result.review')}</span></button>
          <button class="btn btn-ghost" data-sheet="pgn">${icon('copy')} <span>PGN</span></button>
        </div>
        <button class="btn btn-ghost btn-wide" data-sheet="home">${icon('home')} <span>${t('result.changeLevel')}</span></button>
      </div>
    </div>`, {
    onAction: (a, b) => {
      if (a === 'again') newGame({ level: g.level, colorChoice: g.colorChoice });
      if (a === 'undo') undo();
      if (a === 'review') closeSheet(true);
      if (a === 'key') {
        closeSheet(true);
        if (!learnOn()) setLearn(true);
        navigate(Number(b.dataset.ply));
      }
      if (a === 'pgn') copyPgn();
      if (a === 'home') show('home');
    },
  });
}

/** Bilan de la partie : précision, nombre d'erreurs, moments clés. */
function reviewSumHtml(g) {
  const h = g.history();
  const notes = h.map((m, i) => (m.color === g.playerColor ? g.notes[i] || null : null));
  const pending = reviewPending(g);
  if (!notes.some(Boolean)) return pending ? `<p class="muted small">${t('review.analysing')}</p>` : '';
  const s = summary(notes);
  const counts = ['blunder', 'mistake', 'inaccuracy'].filter((c) => s.counts[c])
    .map((c) => `<span class="tag tag-${c}">${SYMBOL[c]} ${t(`review.class.${c}`)} · ${s.counts[c]}</span>`);
  const good = s.counts.best + s.counts.excellent;
  if (good) counts.unshift(`<span class="tag tag-best">${t('review.class.best')} / ${t('review.class.excellent')} · ${good}</span>`);
  const key = s.key.map(({ n, i }) => {
    const m = h[i];
    const num = `${Math.floor(i / 2) + 1}.${m.color === 'b' ? '..' : ''}`;
    const w = n.why[0];
    return `<button class="key-mv" data-sheet="key" data-ply="${i}"><b>${num} ${esc(sanL(m.san))}${SYMBOL[n.cls]}</b><span class="key-why">${w ? esc(t(`why.${w.k}`, w.p)) : ''}</span>${icon('eye')}</button>`;
  }).join('');
  return `<h3>${t('review.title')}</h3>
    <div class="counts"><span class="tag tag-good">${t('review.accuracy')} ${Math.round(s.accuracy)} %</span>${counts.join('')}${g.hints ? `<span class="tag tag-free">${t('review.hints', { count: g.hints })}</span>` : ''}</div>
    ${key ? `<h3>${t('review.key')}</h3>${key}<p class="muted small">${t('review.keyHelp')}</p>` : `<p class="muted small">${t('review.noKey')}</p>`}
    ${pending ? `<p class="muted small">${t('review.analysing')}</p>` : ''}`;
}
function refreshResultReview(g) {
  const el = $('#review-sum');
  if (el && S.game === g && g.isOver) el.innerHTML = reviewSumHtml(g);
}

function openGameMenu() {
  const g = S.game;
  const over = g.isOver;
  openSheet(`
    ${sheetHead(t('menu.title'))}
    <button class="menu-item" data-sheet="new">${icon('restart')} ${t('menu.newGame')}</button>
    <button class="menu-item" data-sheet="home">${icon('home')} ${t('menu.changeLevel')}</button>
    <button class="menu-item" data-sheet="flip">${icon('flip')} ${t('tool.flip')}</button>
    <button class="menu-item" data-sheet="pgn">${icon('copy')} ${t('menu.copyPgn')}</button>
    <button class="menu-item" data-sheet="motifs">${icon('bolt')} ${t('motif.title')}</button>
    <button class="menu-item" data-sheet="stats">${icon('chart')} ${t('stats.title')}</button>
    ${over ? `<button class="menu-item" data-sheet="result">${icon('trophy')} ${t('menu.showResult')}</button>`
    : `<button class="menu-item danger" data-sheet="resign">${icon('flag')} <span>${t('menu.resign')}</span></button>`}
  `, {
    onAction: (a, b) => {
      if (a === 'close') closeSheet(true);
      if (a === 'new') {
        if (!over && g.ply > 1 && !b.dataset.confirm) { b.dataset.confirm = '1'; b.lastChild.textContent = ' ' + t('common.tapAgainNew'); return; }
        newGame({ level: g.level, colorChoice: g.colorChoice });
      }
      if (a === 'home') show('home');
      if (a === 'pgn') { copyPgn(); closeSheet(); }
      if (a === 'flip') { closeSheet(); flip(); }
      if (a === 'stats') openStats(g.level);
      if (a === 'motifs') openMotifsSheet();
      if (a === 'result') openResult();
      if (a === 'resign') {
        if (b.dataset.confirm) { closeSheet(); resign(); }
        else { b.dataset.confirm = '1'; b.lastChild.textContent = t('common.tapAgainResign'); }
      }
    },
  });
}

async function copyPgn() {
  const g = S.game;
  const you = t('game.you'), cpu = `Stockfish (${t(`level.${g.level}.name`)})`;
  const pgn = g.pgn({ white: g.playerColor === 'w' ? you : cpu, black: g.playerColor === 'b' ? you : cpu, event: t('app.title') });
  try {
    await navigator.clipboard.writeText(pgn);
    toast(t('toast.pgnCopied'));
  } catch {
    openSheet(`${sheetHead('PGN')}<textarea rows="8" readonly>${esc(pgn)}</textarea>`, { onAction: (a) => a === 'close' && closeSheet(true) });
  }
}

// ---------------------------------------------------------------- Réglages
const SETTINGS_SCHEMA = [
  ['learn', ['learn']],
  ['play', ['showLegal', 'showLastMove', 'autoQueen']],
  ['look', ['showCoords', 'reduceMotion']],
  ['feel', ['sound', 'haptics']],
];
const BOARD_THEMES = ['wood', 'green', 'blue', 'gray'];
function openSettings() {
  const st = S.settings;
  const desc = (k) => (has(`settings.desc.${k}`) ? t(`settings.desc.${k}`) : '');
  const seg = (key, values, label) => `<div class="segmented" role="radiogroup" aria-label="${label}">${values.map((v) => `<button role="radio" aria-checked="${st[key] === v}" data-sheet="set" data-k="${key}" data-v="${v}">${t(`settings.opts.${key}.${v}`)}</button>`).join('')}</div>`;
  openSheet(`
    <div class="settings">
      ${sheetHead(t('settings.title'))}
      <div class="group"><h3>${t('settings.language')}</h3>
        <div class="segmented" role="radiogroup" aria-label="${t('settings.language')}">${getLanguages().map((l) => `<button role="radio" aria-checked="${getLanguage() === l.code}" data-sheet="lang" data-v="${l.code}" lang="${l.code}">${esc(l.name)}</button>`).join('')}</div>
      </div>
      <div class="group"><h3>${t('settings.theme')}</h3>${seg('theme', ['auto', 'light', 'dark', 'contrast'], t('settings.theme'))}</div>
      <div class="group"><h3>${t('settings.board')}</h3>
        <div class="swatches" role="radiogroup" aria-label="${t('settings.board')}">${BOARD_THEMES.map((v) => `<button class="swatch sw-${v}" role="radio" aria-checked="${st.boardTheme === v}" data-sheet="set" data-k="boardTheme" data-v="${v}" aria-label="${t(`settings.opts.boardTheme.${v}`)}"><i></i><i></i><i></i><i></i></button>`).join('')}</div>
      </div>
      <div class="group"><h3>${t('settings.piecesTitle')}</h3>${seg('pieces', ['standard', 'staunty'], t('settings.piecesTitle'))}</div>
      ${SETTINGS_SCHEMA.map(([group, items]) => `
        <div class="group"><h3>${t(`settings.groups.${group}`)}</h3>
          ${items.map((k) => `
            <label class="switch-row">
              <span class="switch-text"><span>${t(`settings.items.${k}`)}</span>${desc(k) ? `<small>${desc(k)}</small>` : ''}</span>
              <input type="checkbox" class="switch" data-setting="${k}" ${st[k] ? 'checked' : ''}>
            </label>`).join('')}
        </div>`).join('')}
      <div class="group"><h3>Lichess</h3>
        <div class="lichess-row">
          <span class="switch-text"><span>${lichess.isConnected() ? t('lichess.connectedAs', { name: lichess.accountName() || '?' }) : t('lichess.title')}</span><small>${t('lichess.desc')}</small></span>
          <button class="btn btn-ghost" data-sheet="${lichess.isConnected() ? 'lichess-off' : 'lichess-on'}">${t(lichess.isConnected() ? 'lichess.disconnect' : 'lichess.connect')}</button>
        </div>
      </div>
      <p class="about">${t('settings.about', { version: APP_VERSION })}</p>
      <div class="sheet-actions"><button class="btn btn-ghost btn-wide danger" data-sheet="reset">${icon('trash')} <span>${t('settings.reset')}</span></button></div>
    </div>`, {
    onAction: (a, b) => {
      if (a === 'close') closeSheet(true);
      if (a === 'lang') setLanguage(b.dataset.v, { persist: true }).then(() => { closeSheet(); openSettings(); });
      if (a === 'set') {
        const k = b.dataset.k;
        st[k] = b.dataset.v;
        $$(`[data-k="${k}"]`).forEach((x) => x.setAttribute('aria-checked', x === b));
        store.saveSettings(st);
        applyTheme();
        applyBoardStyle();
        syncBoard();
      }
      if (a === 'lichess-on') { persist(); lichess.connect(); }
      if (a === 'lichess-off') { lichess.disconnect(); LS.statsFen = null; toast(t('lichess.disconnected')); closeSheet(); openSettings(); }
      if (a === 'reset') {
        if (b.dataset.confirm) { store.remove('stats'); toast(t('toast.statsReset')); closeSheet(true); }
        else { b.dataset.confirm = '1'; b.lastChild.textContent = t('common.tapAgain'); }
      }
    },
    onClose: () => { if (S.screen === 'game') renderGame(); else renderHome(); },
  });
  $('#sheet-content').addEventListener('change', (e) => {
    const k = e.target.dataset.setting;
    if (!k) return;
    S.settings[k] = e.target.checked;
    store.saveSettings(S.settings);
    configureFeedback(S.settings);
    applyTheme();
    applyBoardStyle();
    if (k === 'sound' && e.target.checked) feedback.move();
    if (k === 'learn') setLearn(e.target.checked);
    syncBoard();
    if (S.game) renderGame();
  });
}

// ---------------------------------------------------------------- Statistiques
function openStats() {
  const stats = store.loadStats();
  const rows = LEVELS.map((l) => {
    const s = store.levelStats(stats, l.id);
    return `<tr><th>${t(`level.${l.id}.name`)}</th><td>${s.played}</td><td class="good">${s.won}</td><td>${s.drawn}</td><td class="bad">${s.lost}</td><td>${s.bestStreak}</td></tr>`;
  }).join('');
  openSheet(`
    ${sheetHead(t('stats.title'))}
    <table class="stats">
      <thead><tr><th></th><th>${t('stats.played')}</th><th>${t('stats.won')}</th><th>${t('stats.drawn')}</th><th>${t('stats.lost')}</th><th>${t('stats.bestStreak')}</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>`, { onAction: (a) => a === 'close' && closeSheet(true) });
}

// ---------------------------------------------------------------- Actions et clavier
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-action]');
  if (!b) return;
  feedback.unlock();
  const a = b.dataset.action;
  ({
    'new-game': () => newGame(),
    continue: continueGame,
    home: () => show('home'),
    'open-settings': openSettings,
    'open-stats': () => openStats(),
    'game-menu': openGameMenu,
    undo,
    flip,
    hint,
    'nav-prev': () => navigate('prev'),
    'nav-next': () => navigate('next'),
    'nav-last': () => navigate('last'),
    learn: () => setLearn(!learnOn()),
    'opening-sheet': openOpeningSheet,
    train: openTrain,
    install,
    'install-dismiss': () => { store.save('installDismissed', true); renderInstall(); },
    'pz-retry': () => PZ.p && startPuzzle(PZ.motif, { puzzle: PZ.p, lesson: PZ.lesson }),
    'pz-hint': pzHint,
    'pz-solution': pzSolution,
    'pz-next': () => PZ.motif && startPuzzle(PZ.motif),
  })[a]?.();
});

document.addEventListener('keydown', (e) => {
  if (e.target.closest('input, select, textarea')) return;
  if (e.key === 'Escape') { if (sheetOpen()) closeSheet(true); return; }
  if (S.screen !== 'game' || sheetOpen()) return;
  const k = e.key.toLowerCase();
  if ((e.ctrlKey || e.metaKey) && k === 'z') { e.preventDefault(); undo(); return; }
  if (e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === 'ArrowLeft') { e.preventDefault(); navigate('prev'); }
  else if (e.key === 'ArrowRight') { e.preventDefault(); navigate('next'); }
  else if (e.key === 'ArrowUp' || e.key === 'Home') { e.preventDefault(); navigate('first'); }
  else if (e.key === 'ArrowDown' || e.key === 'End') { e.preventDefault(); navigate('last'); }
  else if (k === 'u') undo();
  else if (k === 'f') flip();
  else if (k === 'h') hint();
  else if (k === 'n') openGameMenu();
  else if (k === 'l') setLearn(!learnOn());
});

// Pause automatique : rien à faire (pas de pendule), mais on sauvegarde en quittant.
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

// ---------------------------------------------------------------- Installer l'application
// iPhone : Safari n'a pas de bouton « Installer » ; on explique Partager → Sur l'écran d'accueil.
// Android et PC (Chrome, Edge) : le navigateur propose l'installation, on la déclenche d'un bouton.
const isStandalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
let installEvent = null;
window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); installEvent = e; renderInstall(); });
window.addEventListener('appinstalled', () => { installEvent = null; renderInstall(); });
function renderInstall() {
  const card = $('#install-card');
  const show = !isStandalone() && !store.load('installDismissed') && (isIOS() || !!installEvent);
  card.hidden = !show;
  if (!show) return;
  $('#install-text').innerHTML = isIOS() ? t('install.ios', { share: '§' }).replace('§', icon('iosShare')) : t('install.other');
  $('#install-btn').hidden = !installEvent;
}
async function install() {
  if (!installEvent) return;
  installEvent.prompt();
  await installEvent.userChoice.catch(() => null);
  installEvent = null;
  renderInstall();
}

// ---------------------------------------------------------------- Langue et démarrage
function onLangChanged() {
  syncLangPicker();
  renderInstall();
  buildLevels();
  renderHome();
  if (S.game) renderGame();
}
function syncLangPicker() {
  const sel = $('#lang-select');
  const langs = getLanguages();
  if (sel.options.length !== langs.length) sel.innerHTML = langs.map((l) => `<option value="${l.code}" lang="${l.code}">${esc(l.name)}</option>`).join('');
  sel.value = getLanguage();
  $('#lang-short').textContent = getLanguage().toUpperCase();
}

async function init() {
  await initI18n();
  setSanFormatter(sanL);
  onLanguageChange(onLangChanged);
  syncLangPicker();
  $('#lang-select').addEventListener('change', (e) => setLanguage(e.target.value, { persist: true }));
  applyTheme();
  configureFeedback(S.settings);
  hydrateIcons();
  buildLevels();
  board = new BoardView($('#board'), {
    legalFrom: (sq) => (S.game && S.view === null && S.game.isPlayerTurn ? S.game.legalMoves(sq) : []),
    onMove: onPlayerMove,
    onIllegal: () => feedback.illegal(),
    showLegal: () => S.settings.showLegal,
    autoQueen: () => S.settings.autoQueen,
  });
  pzBoard = new BoardView($('#pz-board'), {
    legalFrom: (sq) => (pzMyTurn() ? PZ.c.moves({ square: sq, verbose: true }) : []),
    onMove: onPzMove,
    onIllegal: () => feedback.illegal(),
    showLegal: () => S.settings.showLegal,
    autoQueen: () => false,
  });
  applyBoardStyle();
  S.game = Game.fromJSON(store.load('current'));
  show('home');
  if (learnOn()) ensureOpenings();
  renderInstall();
  // Retour de la connexion Lichess (OAuth) : ?code=…
  lichess.completeLogin().then((ok) => { if (ok === true) toast(t('lichess.connectedToast')); else if (ok === false) toast(t('lichess.failed')); });
  // Le moteur se charge en arrière-plan dès l'accueil : la première partie démarre sans attente.
  setTimeout(warmEngine, 300);
  setTimeout(() => analyst.start().catch(() => {}), 1200);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  document.body.classList.add('ready');
}
init();

// Exposé pour les tests automatisés (QA navigateur).
window.__chess = { S, TS, PZ, startPuzzle, openTrain, pzMove: onPzMove, engine, analyst, get board() { return board; }, Game, startGame, newGame, navigate, undo, hint, move: onPlayerMove, evalPos, openResult };
