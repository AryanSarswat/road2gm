import { test } from 'node:test';
import assert from 'node:assert/strict';
import { habitsOf, habitSummary, checklist, HABITS } from '../src/habits.js';

const later = '2099-01-01';
// After 1.e4 d5: White can take on d5.
const SCANDI = 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2';

test('taking when the engine preferred a quiet move is a snap capture', () => {
  const card = { fen: SCANDI, color: 'w', played: 'exd5', best: 'Nc3', refutation: 'Nf6', verdict: 'inaccuracy', due: later };
  assert.deepEqual(habitsOf(card), [HABITS.snap]);
});

test('a capture punished at once by a capture or check is a poisoned capture', () => {
  // 1.e4 e5 2.Bc4 Nc6: Bxf7+?? Kxf7, the pawn was defended by the king.
  const fen = 'r1bqkbnr/pppp1ppp/2n5/4p3/2B1P3/8/PPPP1PPP/RNBQK1NR w KQkq - 2 3';
  const card = { fen, color: 'w', played: 'Bxf7+', best: 'Nf3', refutation: 'Kxf7 Qh5+', verdict: 'blunder', due: later };
  assert.deepEqual(habitsOf(card), [HABITS.poisoned]);
});

test('missing a fork is a missed double threat', () => {
  // Nc7+ forks the king on e8 and the rook on a8.
  const fen = 'r3k3/8/8/3N4/8/8/8/4K3 w - - 0 30';
  const card = { fen, color: 'w', played: 'Kd2', best: 'Nc7+', refutation: 'Kd7', verdict: 'blunder', due: later };
  assert.deepEqual(habitsOf(card), [HABITS.doubleThreat]);
});

test('in an endgame, preferring a pawn move to the engine\'s king move is a passive king', () => {
  const fen = '8/5k2/8/8/8/8/5PPP/6K1 w - - 0 40';
  const card = { fen, color: 'w', played: 'h3', best: 'Kf1', refutation: 'Ke6', verdict: 'inaccuracy', due: later };
  assert.ok(habitsOf(card).includes(HABITS.passiveKing));
});

test('course misses and opening deviations have no habits; the summary counts game mistakes', () => {
  const snap = { fen: SCANDI, color: 'w', played: 'exd5', best: 'Nc3', refutation: 'Nf6' };
  assert.deepEqual(habitsOf({ ...snap, type: 'course' }), []);
  assert.deepEqual(habitSummary([snap, snap, { ...snap, type: 'book' }]), [[HABITS.snap, 2]]);
});

test('the checklist appears only when a habit is at stake, and never uses the engine', () => {
  assert.deepEqual(checklist('rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'), []); // nothing to take, nothing to recapture
  const items = checklist(SCANDI);
  assert.match(items[0], /capture is available/);
  assert.match(items.at(-1), /two threats/);
  const after = checklist('rnbqkbnr/ppp1pppp/8/3P4/8/8/PPPP1PPP/RNBQKBNR b KQkq - 0 2', { captured: 'p', to: 'd5' });
  assert.match(after[0], /just took on d5/);
});
