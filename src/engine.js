import { spawn } from 'node:child_process';
import readline from 'node:readline';

// One Stockfish process speaking UCI. Searches are queued so callers never interleave.
export class Engine {
  // onSearch, if given, gets the stats of every finished search (for the engine log).
  constructor(name, onSearch) {
    this.name = name;
    this.onSearch = onSearch;
    this.proc = spawn(process.env.STOCKFISH_PATH || 'stockfish');
    this.proc.on('error', err => { console.error(`Could not start Stockfish: ${err.message}`); process.exit(1); });
    readline.createInterface({ input: this.proc.stdout }).on('line', line => this.onLine?.(line));
    this.queue = Promise.resolve();
    this.current = {}; // options already sent, so Hash isn't reallocated (and cleared) on every search
    this.running = null; // { fen, go, since } while a search is on, for the engine log
    this.send('uci');
  }

  send(cmd) { this.proc.stdin.write(cmd + '\n'); }

  // Ends the running search early if it has gone stale; it still resolves, with what it found so far.
  stopIfStale() {
    if (this.running?.isStale?.()) this.send('stop');
  }

  // Returns { bestmove, pv, score, lines, stats } where scores are from White's view: { cp } or { mate }.
  // lines holds the first move and score of every MultiPV line (just one unless MultiPV is set).
  // isStale, if given, is checked when the search's turn comes; a stale search is skipped and resolves to null.
  search(fen, go, options = {}, isStale) {
    if (/[\r\n]/.test(fen)) return Promise.reject(new Error('Invalid FEN'));
    const run = () => isStale?.() ? null : new Promise(resolve => {
      this.running = { fen, go, since: Date.now(), isStale };
      const whiteToMove = fen.split(' ')[1] === 'w';
      let pv = [], score = { cp: 0 };
      const lines = {};
      const stats = {};
      this.onLine = line => {
        const m = line.startsWith('info') && !/ (lower|upper)bound/.test(line) && line.match(/ score (cp|mate) (-?\d+)/);
        if (line.startsWith('info')) for (const k of ['depth', 'seldepth', 'nodes', 'nps', 'time', 'hashfull']) {
          const v = line.match(new RegExp(` ${k} (\\d+)`))?.[1];
          if (v) stats[k] = Number(v);
        }
        if (m) {
          const v = Number(m[2]) * (whiteToMove ? 1 : -1);
          // "mate 0" means the side to move is already mated.
          const s = m[1] === 'mate' && v === 0 ? { cp: whiteToMove ? -10000 : 10000 } : { [m[1]]: v };
          const linePv = line.match(/ pv (.+)$/)?.[1].split(' ') ?? [];
          const index = Number(line.match(/ multipv (\d+)/)?.[1] ?? 1);
          if (linePv[0]) lines[index] = { move: linePv[0], score: s, pv: linePv };
          if (index === 1) { score = s; if (linePv.length) pv = linePv; }
        } else if (line.startsWith('bestmove')) {
          this.onLine = null;
          this.running = null;
          const result = { bestmove: line.split(' ')[1], pv, score, lines: Object.values(lines), stats };
          this.onSearch?.({ engine: this.name, fen, go, multipv: Object.keys(lines).length, ...stats, lines: result.lines.slice(0, 5) });
          resolve(result);
        }
      };
      for (const [name, value] of Object.entries(options)) {
        if (this.current[name] === value) continue;
        this.current[name] = value;
        this.send(`setoption name ${name} value ${value}`);
      }
      this.send(`position fen ${fen}`);
      this.send(go);
    });
    return (this.queue = this.queue.then(run, run));
  }
}

// Remembers analyses by depth and FEN. A prefetch (isStale given) may be skipped or stopped and is then forgotten;
// once a real request (no isStale) asks for the same position it is claimed, so it can no longer go stale.
export function analysisCache(search, max = 64) {
  const entries = new Map();
  const analyse = (fen, depth, opts, isStale) => {
    const key = `${depth} ${fen}`;
    const cached = entries.get(key);
    if (cached) {
      if (!isStale) cached.claimed = true;
      return cached.result;
    }
    const entry = { claimed: !isStale };
    const stale = () => !entry.claimed && isStale();
    entry.result = search(fen, depth, opts, stale).then(r => {
      if (!r || stale()) entries.delete(key); // skipped or cut short: not worth keeping
      return r;
    }, e => { entries.delete(key); throw e; });
    entries.set(key, entry);
    if (entries.size > max) entries.delete(entries.keys().next().value);
    return entry.result;
  };
  analyse.has = (fen, depth) => entries.has(`${depth} ${fen}`);
  return analyse;
}
