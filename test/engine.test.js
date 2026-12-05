// Talks to the real Stockfish on PATH, as the app does.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { Engine } from '../src/engine.js';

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
