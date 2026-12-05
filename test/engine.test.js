// Talks to the real Stockfish on PATH, as the app does.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Engine, analysisCache } from '../src/engine.js';

const logged = [];
const engine = new Engine('Test', e => logged.push(e));
after(() => engine.proc.kill());

test('a search reports scores from White\'s view, its lines and stats for the engine log', async () => {
  // Black to move, a queen down: White's view must be positive.
  const r = await engine.search('4k3/8/8/8/8/8/8/3QK3 b - - 0 1', 'go depth 10', { MultiPV: 2 });
  assert.ok(r.score.cp > 500 || r.score.mate > 0, JSON.stringify(r.score));
  assert.equal(r.lines.length, 2);
  assert.ok(r.lines[0].pv.length > 0);
  for (const k of ['depth', 'seldepth', 'nodes', 'nps', 'time']) assert.ok(Number.isInteger(r.stats[k]), k);
  assert.equal(r.stats.depth, 10);
  assert.equal(logged.at(-1).engine, 'Test');
  assert.equal(logged.at(-1).go, 'go depth 10');
});

test('a mated side to move scores as lost, not as mate 0', async () => {
  const r = await engine.search('7k/6Q1/6K1/8/8/8/8/8 b - - 0 1', 'go depth 5');
  assert.equal(r.score.cp, 10000);
});

test('a FEN with a newline is refused, so it cannot inject UCI commands', async () => {
  await assert.rejects(engine.search('8/8/8/8/8/8/8/8 w - - 0 1\nquit', 'go depth 1'));
});

test('a search that went stale while queued is skipped, and the one running is visible for the log', async () => {
  const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
  const first = engine.search(START, 'go depth 12');
  await new Promise(r => setImmediate(r)); // the queue starts it on the next tick
  assert.equal(engine.running?.go, 'go depth 12');
  let stale = false;
  const skipped = engine.search(START, 'go depth 30', {}, () => stale); // would take minutes if it ran
  stale = true; // a newer request arrived while it waited
  await first;
  assert.equal(await skipped, null);
  assert.equal(engine.running, null);
});

test('movetime caps a depth search, so one sharp position cannot hold up the queue', async () => {
  const t = Date.now();
  await engine.search('r1b1kbnr/pppp1p1p/2n5/4N3/3PP1pq/2N3P1/PPP5/R1BQKB1R b KQkq - 0 8', 'go depth 40 movetime 300');
  assert.ok(Date.now() - t < 2000);
});

test('a prefetched analysis is reused, and claiming it protects it from going stale', async () => {
  const calls = [];
  let release;
  const search = (fen, depth, opts, isStale) => { calls.push(isStale); return new Promise(r => (release = () => r(isStale() ? null : { fen }))); };
  const analyse = analysisCache(search);
  let stale = false;
  const prefetched = analyse('A', 20, {}, () => stale);
  const asked = analyse('A', 20, {}); // the player played that move: same search, now claimed
  stale = true;                        // ...and later the position moved on
  release();
  assert.deepEqual(await asked, { fen: 'A' });
  assert.equal(await prefetched, await asked);
  assert.equal(calls.length, 1);
  assert.ok(analyse.has('A', 20));
});

test('an unclaimed prefetch that went stale is forgotten, so it is searched afresh if asked for later', async () => {
  const analyse = analysisCache(async (fen, depth, opts, isStale) => (isStale() ? null : { fen }));
  assert.equal(await analyse('B', 20, {}, () => true), null);
  assert.ok(!analyse.has('B', 20));
});

test('stopIfStale stops only a search that has gone stale', async () => {
  let stale = false;
  const t = Date.now();
  const r = engine.search('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1', 'go infinite', {}, () => stale);
  await new Promise(res => setTimeout(res, 100));
  engine.stopIfStale(); // not stale yet: keeps going
  assert.ok(engine.running);
  stale = true;
  engine.stopIfStale();
  assert.ok((await r).bestmove);
  assert.ok(Date.now() - t < 2000);
});
