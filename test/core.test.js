import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { OPENINGS, nameOpening } from '../src/openings.js';
import { judgeMove } from '../src/judge.js';

test('every opening line is legal, so book play never crashes mid-game', () => {
  for (const o of OPENINGS) {
    const c = new Chess();
    for (const san of o.moves) assert.doesNotThrow(() => c.move(san), `${o.name}: ${san}`);
  }
});

test('opening naming is unambiguous or stays silent', () => {
  assert.equal(nameOpening(['e4', 'c5', 'Nf3', 'd6', 'd4', 'cxd4', 'Nxd4', 'Nf6', 'Nc3', 'a6']), 'Sicilian Defence: Najdorf');
  assert.equal(nameOpening(['e4', 'c5', 'Nf3']), 'Sicilian Defence'); // family shared by tied lines
  assert.equal(nameOpening(['e4', 'e5', 'Nf3', 'Nc6']), null); // Italian, Ruy, Scotch all still possible
  assert.equal(nameOpening(['a3']), null);
});

test('losing a winning edge in an equal position is a blunder', () => {
  assert.equal(judgeMove({ cp: 30 }, { cp: -300 }, 'w').verdict, 'blunder');
});

test('a big eval drop while still clearly winning is not flagged', () => {
  assert.equal(judgeMove({ cp: 1500 }, { cp: 1000 }, 'w').verdict, null);
});

test('judging is from the mover\'s side: Black gains when the eval goes down', () => {
  assert.equal(judgeMove({ cp: 0 }, { cp: -200 }, 'b').verdict, null);
  assert.equal(judgeMove({ cp: 0 }, { cp: 130 }, 'b').verdict, 'mistake');
  assert.equal(judgeMove({ cp: 0 }, { cp: 40 }, 'b').verdict, null); // tiny slips are not flagged
});

test('allowing a forced mate is a blunder even from a good position', () => {
  assert.equal(judgeMove({ cp: 150 }, { mate: -3 }, 'w').verdict, 'blunder');
});

import { schedule, dueCards, themeSummary } from '../src/review.js';
import { parseReply, streamEvent, buildPrompt } from '../src/coach.js';

test('a mistake you keep getting right is reviewed less and less often', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  let card = { box: 0 };
  const gaps = [];
  for (let i = 0; i < 3; i++) {
    card = schedule(card, true, now);
    gaps.push((Date.parse(card.due) - now) / 864e5);
  }
  assert.deepEqual(gaps, [1, 3, 7]);
});

test('getting a card wrong sends it straight back into today\'s queue', () => {
  const now = Date.parse('2026-01-01T00:00:00Z');
  const card = schedule({ box: 4 }, false, now);
  assert.equal(card.box, 0);
  assert.equal(dueCards([card], now).length, 1);
});

test('only cards whose time has come are due, oldest first', () => {
  const now = Date.parse('2026-01-10T00:00:00Z');
  const cards = [{ id: 'later', due: '2026-01-11T00:00:00Z' }, { id: 'b', due: '2026-01-09T00:00:00Z' }, { id: 'a', due: '2026-01-01T00:00:00Z' }];
  assert.deepEqual(dueCards(cards, now).map(c => c.id), ['a', 'b']);
});

test('recurring weaknesses are listed most frequent first', () => {
  assert.equal(themeSummary([{ theme: 'King safety' }, { theme: 'Hanging piece' }, { theme: 'Hanging piece' }, {}]), 'Hanging piece ×2, King safety ×1');
});

test('Claude\'s theme line is split from the explanation and unknown themes are dropped', () => {
  assert.deepEqual(parseReply('Theme: Hanging piece\n\nYour knight on f3...'), { theme: 'Hanging piece', text: 'Your knight on f3...' });
  assert.equal(parseReply('Theme: vibes\nText').theme, null);
  assert.equal(parseReply('No theme line').text, 'No theme line');
});

test('streamed Claude output yields only reply text and the final result, never thinking', () => {
  const ev = obj => JSON.stringify(obj);
  assert.deepEqual(streamEvent(ev({ type: 'stream_event', event: { delta: { type: 'text_delta', text: 'Nf3' } } })), { text: 'Nf3' });
  assert.equal(streamEvent(ev({ type: 'stream_event', event: { delta: { type: 'thinking_delta', thinking: 'hmm' } } })), null);
  assert.deepEqual(streamEvent(ev({ type: 'result', is_error: false, result: 'Theme: Hanging piece\nText' })), { result: 'Theme: Hanging piece\nText' });
  assert.deepEqual(streamEvent(ev({ type: 'result', is_error: true, result: 'Not logged in' })), { error: 'Not logged in' });
  assert.equal(streamEvent('not json'), null); // a half line or stray output is skipped, not fatal
});

test('the prompt hands Claude the engine facts, tagged with the position each line starts from', () => {
  const m = { fen: '8/8/8/8/8/8/8/K6k w - - 0 1', color: 'w', played: 'Kb1', verdict: 'mistake', drop: 12, evalBefore: '0.00', evalAfter: '0.00', best: 'Ka2', bestLine: 'Ka2 Kg2', refutation: 'Kg2' };
  const prompt = buildPrompt(m, { lines: [{ eval: '0.00', san: 'Ka2 Kg2' }], habits: ['Passive king in the endgame'], rating: '1450' });
  assert.match(prompt, /Best line: <moves from="before">Ka2 Kg2<\/moves>/);
  assert.match(prompt, /reply line after the student's move: <moves from="after">Kg2<\/moves>/);
  assert.match(prompt, /0\.00: <moves from="before">Ka2 Kg2<\/moves>/);
  assert.match(prompt, /Passive king/);
  assert.doesNotMatch(buildPrompt(m), /undefined|Thinking habits|top lines/); // missing context is left out, not printed as blanks
});
