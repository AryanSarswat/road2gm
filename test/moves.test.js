import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pvToSan, sanList, playLine, parseTagged } from '../src/moves.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const AFTER_E4 = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

test('engine UCI lines become SAN and stop at the first move that does not fit', () => {
  assert.equal(pvToSan(START, ['e2e4', 'e7e5', 'g1f3']), 'e4 e5 Nf3');
  assert.equal(pvToSan(START, ['e2e4', 'e2e4']), 'e4');
});

test('move numbers and annotation marks are ignored when reading a line', () => {
  assert.deepEqual(sanList('1. e4 e5 2. Nf3!? 2...Nc6'), ['e4', 'e5', 'Nf3', 'Nc6']);
});

test('a line with an invented move is rejected as a whole, so nothing wrong is ever animated', () => {
  assert.equal(playLine(START, ['e4', 'e5', 'Qxf7']), null);
  assert.deepEqual(playLine(START, ['e4']), [{ san: 'e4', fen: AFTER_E4, lastMove: ['e2', 'e4'] }]);
});

test('tagged lines are played from the position their tag names; illegal or unknown ones stay text', () => {
  const parts = parseTagged('Play <moves from="before">e4 e5</moves>, not <moves from="after">e4</moves> or <moves from="x">e4</moves>.',
    { before: START, after: AFTER_E4 });
  assert.equal(parts[0].text, 'Play ');
  assert.equal(parts[1].fen, START);
  assert.equal(parts[1].steps.length, 2);
  assert.deepEqual(parts.filter(p => p.invalid).map(p => p.text), ['e4', 'e4']); // e4 again is illegal after 1.e4; "x" is no start
  assert.equal(parts.at(-1).text, '.');
});

test('while streaming, a tag that has not closed yet is held back instead of shown half-written', () => {
  const starts = { before: START };
  assert.deepEqual(parseTagged('Try <moves from="before">e4 e', starts), [{ text: 'Try ' }]);
  assert.equal(parseTagged('Try <moves from="before">e4 e5</moves> then', starts).length, 3);
});
