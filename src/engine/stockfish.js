// Pilote UCI de Stockfish (WASM « lite », mono-thread) exécuté dans un Web Worker.
// Le moteur tourne en arrière-plan : l'interface reste fluide pendant qu'il réfléchit.
import { levelOptions, goCommand } from './levels.js';

const WORKER_URL = new URL('../../vendor/stockfish/stockfish-19-lite-single.js', import.meta.url);

export class Engine {
  constructor(url = WORKER_URL) {
    this.url = url;
    this.worker = null;
    this.ready = null;
    this.listeners = new Set();
    this.queue = Promise.resolve();
    this.searching = false;
    this.generation = 0;
    this.level = null;
  }

  /** Démarre le worker (une seule fois) et attend « readyok ». */
  start() {
    if (this.ready) return this.ready;
    this.ready = new Promise((resolve, reject) => {
      try {
        this.worker = new Worker(this.url);
      } catch (e) { reject(e); return; }
      this.worker.onmessage = (e) => {
        const line = typeof e.data === 'string' ? e.data : String(e.data);
        for (const fn of [...this.listeners]) fn(line);
      };
      this.worker.onerror = (e) => reject(e);
      this.waitFor((l) => l === 'uciok').then(() => {
        this.send('isready');
        return this.waitFor((l) => l === 'readyok');
      }).then(resolve, reject);
      this.send('uci');
    });
    return this.ready;
  }

  send(cmd) { this.worker?.postMessage(cmd); }

  /** Résout avec la première ligne qui satisfait `test`. */
  waitFor(test) {
    return new Promise((resolve) => {
      const fn = (line) => { if (test(line)) { this.listeners.delete(fn); resolve(line); } };
      this.listeners.add(fn);
    });
  }

  /** Annule la recherche en cours : son résultat sera ignoré. */
  cancel() {
    this.generation++;
    if (this.searching) this.send('stop');
  }

  /** Nouvelle partie : vide les tables du moteur. */
  newGame() {
    this.cancel();
    this.queue = this.queue.then(async () => {
      await this.start();
      this.send('ucinewgame');
      this.send('isready');
      await this.waitFor((l) => l === 'readyok');
    });
    return this.queue;
  }

  /**
   * Analyse à pleine force : évaluation et meilleures variantes (MultiPV).
   * Les scores sont donnés du point de vue du camp qui a le trait.
   * @returns {Promise<null | Array<{move:string, cp:number|null, mate:number|null, pv:string[], depth:number}>>}
   */
  analyse(fen, { multipv = 1, movetime = 700, depth = 18 } = {}) {
    const gen = this.generation;
    const job = this.queue.then(async () => {
      if (gen !== this.generation) return null;
      await this.start();
      if (this.level !== 'analysis' || this.multipv !== multipv) {
        this.send('setoption name UCI_LimitStrength value false');
        this.send('setoption name Skill Level value 20');
        this.send(`setoption name MultiPV value ${multipv}`);
        this.level = 'analysis';
        this.multipv = multipv;
      }
      this.send(`position fen ${fen}`);
      this.searching = true;
      const lines = new Map();
      const onInfo = (l) => {
        if (!l.startsWith('info') || !l.includes(' pv ')) return;
        const info = parseInfo(l);
        if (info) lines.set(info.multipv, info);
      };
      this.listeners.add(onInfo);
      const done = this.waitFor((l) => l.startsWith('bestmove'));
      this.send(`go depth ${depth} movetime ${movetime}`);
      await done;
      this.listeners.delete(onInfo);
      this.searching = false;
      if (gen !== this.generation) return null;
      return [...lines.values()].sort((a, b) => a.multipv - b.multipv);
    });
    this.queue = job.catch(() => null);
    return job;
  }

  /**
   * Meilleur coup pour une position, au niveau demandé.
   * @returns {Promise<string|null>} coup UCI (e2e4, e7e8q) ou null si annulé / aucun coup
   */
  bestMove(fen, levelId) {
    const gen = this.generation;
    const job = this.queue.then(async () => {
      if (gen !== this.generation) return null;
      await this.start();
      if (this.level !== levelId) {
        for (const c of levelOptions(levelId)) this.send(c);
        this.level = levelId;
      }
      this.send(`position fen ${fen}`);
      this.searching = true;
      const done = this.waitFor((l) => l.startsWith('bestmove'));
      this.send(goCommand(levelId));
      const line = await done;
      this.searching = false;
      if (gen !== this.generation) return null;
      const mv = line.split(/\s+/)[1];
      return mv && mv !== '(none)' ? mv : null;
    });
    this.queue = job.catch(() => null);
    return job;
  }
}

/** Lit une ligne « info … » de Stockfish. */
export function parseInfo(line) {
  const t = line.split(/\s+/);
  const at = (k) => t.indexOf(k);
  const i = at('pv');
  if (i < 0) return null;
  const sc = at('score');
  if (sc < 0) return null;
  const kind = t[sc + 1], val = Number(t[sc + 2]);
  if (t[sc + 3] === 'lowerbound' || t[sc + 3] === 'upperbound') return null;
  const mp = at('multipv');
  return {
    multipv: mp >= 0 ? Number(t[mp + 1]) : 1,
    depth: Number(t[at('depth') + 1]) || 0,
    cp: kind === 'cp' ? val : null,
    mate: kind === 'mate' ? val : null,
    pv: t.slice(i + 1),
    move: t[i + 1],
  };
}
