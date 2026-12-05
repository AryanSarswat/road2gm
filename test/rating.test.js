import { test } from 'node:test';
import assert from 'node:assert/strict';
import { estimate, history, levelElo, moveAccuracy, gameAccuracy } from '../src/rating.js';

const game = (level, result, extra = {}) => ({ level, result, date: '2026-12-05', ...extra });

test('with no games the estimate is the prior, with a wide range', () => {
  const e = estimate([]);
  assert.ok(Math.abs(e.rating - 1450) <= 10, `${e.rating}`);
  assert.ok(e.high - e.low > 1000);
});

test('beating a level pulls the estimate up, losing pulls it down', () => {
  const wins = estimate(Array(10).fill(game('Elo 1800', 1)));
  const losses = estimate(Array(10).fill(game('Elo 1400', 0)));
  assert.ok(wins.rating > 1800, `${wins.rating}`);
  assert.ok(losses.rating < 1400, `${losses.rating}`);
});

test('even results against one level settle near that level, and the range narrows with games', () => {
  const few = estimate([game('Elo 1600', 1), game('Elo 1600', 0)]);
  const many = estimate(Array(20).fill(0).map((_, i) => game('Elo 1600', i % 2)));
  assert.ok(Math.abs(many.rating - 1600) < 40, `${many.rating}`);
  assert.ok(many.high - many.low < few.high - few.low);
});

test('assisted games and levels without a known Elo do not count', () => {
  const games = [game('Elo 2400', 1, { assisted: true }), game('Level 1 (beginner)', 1), game('Full strength', 0)];
  assert.equal(estimate(games).games, 0);
  assert.equal(history(games).length, 0);
  assert.equal(levelElo('Elo 2000'), 2000);
});

test('accuracy follows the lichess curve: perfect moves 100, a 15-point blunder far lower', () => {
  assert.equal(Math.round(moveAccuracy(0)), 100);
  assert.ok(moveAccuracy(15) < 55);
  assert.equal(gameAccuracy([]), null);
});
