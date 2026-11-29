// Contrôleur de l'interface : écrans, partie contre l'ordinateur, réglages, statistiques.
import { initI18n, t, has, setLanguage, getLanguage, getLanguages, onLanguageChange } from './i18n.js';
import { Game, resolveColor } from './game/game.js';
import { Engine } from './engine/stockfish.js';
import { LEVELS, getLevel, humanize, MIN_THINK_MS } from './engine/levels.js';
import { BoardView, pieceSvg } from './ui/board.js';
import { icon, hydrateIcons } from './ui/icons.js';
import { feedback, configureFeedback } from './ui/feedback.js';
import * as store from './ui/store.js';

const APP_VERSION = '0.1.0';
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

const engine = new Engine();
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
  board?.setStyle({
    theme: S.settings.boardTheme,
    pieces: S.settings.pieces,
    coords: S.settings.showCoords,
    animate: !reducedMotion(),
  });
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
  board.setMarks({ lastMove: S.settings.showLastMove && last ? last : null, check });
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
  if (g.turn !== g.computerColor || S.thinking) { syncBoard(); renderGame(); return; }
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
  } else if (g.isPlayerTurn) {
    msg = g.inCheck ? t('status.youInCheck') : t('status.yourTurn');
    cls = g.inCheck ? 'bad' : 'accent';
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
      html += `<button class="mv${j + 1 === cur ? ' cur' : ''}" data-ply="${j + 1}">${esc(h[j].san)}</button>`;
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
    onAction: (a) => {
      if (a === 'again') newGame({ level: g.level, colorChoice: g.colorChoice });
      if (a === 'undo') undo();
      if (a === 'review') closeSheet(true);
      if (a === 'pgn') copyPgn();
      if (a === 'home') show('home');
    },
  });
}

function openGameMenu() {
  const g = S.game;
  const over = g.isOver;
  openSheet(`
    ${sheetHead(t('menu.title'))}
    <button class="menu-item" data-sheet="new">${icon('restart')} ${t('menu.newGame')}</button>
    <button class="menu-item" data-sheet="home">${icon('home')} ${t('menu.changeLevel')}</button>
    <button class="menu-item" data-sheet="pgn">${icon('copy')} ${t('menu.copyPgn')}</button>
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
      if (a === 'stats') openStats(g.level);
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
    syncBoard();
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
    'nav-prev': () => navigate('prev'),
    'nav-next': () => navigate('next'),
    'nav-last': () => navigate('last'),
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
  else if (k === 'n') openGameMenu();
});

// Pause automatique : rien à faire (pas de pendule), mais on sauvegarde en quittant.
document.addEventListener('visibilitychange', () => { if (document.hidden) persist(); });

// ---------------------------------------------------------------- Langue et démarrage
function onLangChanged() {
  syncLangPicker();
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
  applyBoardStyle();
  S.game = Game.fromJSON(store.load('current'));
  show('home');
  // Le moteur se charge en arrière-plan dès l'accueil : la première partie démarre sans attente.
  setTimeout(warmEngine, 300);
  if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  document.body.classList.add('ready');
}
init();

// Exposé pour les tests automatisés (QA navigateur).
window.__chess = { S, engine, get board() { return board; }, Game, startGame, newGame, navigate, undo, move: onPlayerMove };
