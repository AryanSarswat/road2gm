import { test } from 'node:test';
import assert from 'node:assert/strict';
import { analyse, phaseOf, classify } from '../src/plan.js';

const later = new Date(Date.now() + 1e9).toISOString(); // not due yet
const now = new Date();

// Real positions, so the classifier sees the moves Stockfish would have reported.
const HANGING = { fen: 'rnbqkbnr/pppp1ppp/8/4p3/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', color: 'w', played: 'Ba6', best: 'Nf3', refutation: 'bxa6 Nf3', verdict: 'blunder' };
const THREAT = { fen: 'rnbqkb1r/pppppppp/5n2/8/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 1 2', color: 'w', played: 'a3', best: 'e5', refutation: 'Nxe4 d3', verdict: 'mistake' };
const TACTIC = { fen: 'rnbqkbnr/ppp1pppp/8/3p4/4P3/8/PPPP1PPP/RNBQKBNR w KQkq - 0 2', color: 'w', played: 'Nc3', best: 'exd5', refutation: 'Nf6 d3', verdict: 'inaccuracy' };
const ENDING = { fen: '8/5pk1/6p1/8/3R4/6P1/r4PK1/8 w - - 0 40', color: 'w', played: 'Rd7', best: 'Rd5', refutation: 'Kf6', verdict: 'mistake' };

const courses = [{ id: 'thinking', title: 'Thinking', lessons: [
  { title: 'Threats', exercises: [{}, {}] },
  { title: 'Safety check', exercises: [{}] },
] }, { id: 'endgames', title: 'Endgames', lessons: [{ title: 'Basic mates', exercises: [{}] }] }];

test('game phase comes from the move number and the pieces left', () => {
  assert.equal(phaseOf(HANGING.fen), 'opening');
  assert.equal(phaseOf('r2q1rk1/pp2bppp/2n1bn2/3p4/3P4/2NBBN2/PP3PPP/R2Q1RK1 w - - 0 15'), 'middlegame');
  assert.equal(phaseOf(ENDING.fen), 'endgame');
});

test('mistakes are named from the engine lines, telling a new blunder from an ignored threat', () => {
  assert.equal(classify(HANGING), 'Hanging piece');          // the bishop walked into a pawn capture
  assert.equal(classify(THREAT), 'Missed opponent threat');  // Nxe4 was already possible before a3
  assert.equal(classify(TACTIC), 'Missed tactic');           // exd5 was there and a quiet move was played
  assert.equal(classify(ENDING), 'Endgame technique');
});

test('due reviews come first, then the heaviest weakness', () => {
  const cards = [{ ...ENDING, due: later }, { ...THREAT, verdict: 'blunder', due: new Date(0).toISOString() }];
  const { actions } = analyse({ cards, courses });
  assert.deepEqual(actions.map(a => a.kind), ['review', 'lesson', 'lesson']);
  assert.equal(actions[1].title, 'Threats'); // the blunder outweighs the endgame mistake
  assert.equal(actions[2].course, 'endgames');
});

test('a lesson already solved cleanly is skipped', () => {
  const progress = { 'thinking/0/0': 'solved', 'thinking/0/1': 'solved' };
  assert.equal(analyse({ cards: [{ ...THREAT, due: later }], progress, courses }).actions[0].title, 'Safety check');
});

test('opening mistakes point at the practice line, even from a family name', () => {
  const card = { fen: TACTIC.fen, color: 'b', played: 'Nc3', best: 'Nf3', refutation: 'e6', verdict: 'mistake', opening: 'Sicilian Defence', due: later };
  const [action] = analyse({ cards: [card], courses }).actions;
  assert.equal(action.kind, 'opening');
  assert.match(action.opening, /^Sicilian Defence: /);
});

test('missed course exercises are not counted as game mistakes', () => {
  const plan = analyse({ cards: [{ type: 'course', fen: HANGING.fen, due: later }], courses });
  assert.equal(plan.games, 0);
  assert.deepEqual(plan.actions, [{ kind: 'play' }]);
});

test('the trend is mistakes per 100 moves, and silent until enough moves are played', () => {
  const today = now.toISOString().slice(0, 10);
  const cards = [{ ...THREAT, date: now.toISOString(), due: later }];
  const rate = moves => analyse({ cards, activity: { [today]: moves }, courses, now }).weaknesses[0].per100Moves.recent;
  assert.equal(rate(50), 2);
  assert.equal(rate(10), null);
});
