// Thinking habits from "10 other ways to improve at chess" (Dragos Barosan, banterly.net, 2023).
// habitsOf names the habits a saved mistake broke, from the engine's moves; checklist builds the
// pre-move reminders from the board alone (no engine), so using it doesn't help in rated games.
// Shared by the server and the browser.
import { Chess } from 'chess.js';
import { phaseOf } from './plan.js';

export const HABITS = {
  snap: 'Snap capture',
  poisoned: 'Poisoned capture',
  passiveKing: 'Passive king in the endgame',
  doubleThreat: 'Missed a double threat',
  forcing: 'Missed a forcing move',
};
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };

function play(fen, san) {
  const c = new Chess(fen);
  try { return { chess: c, move: c.move(san) }; } catch { return null; }
}

// Enemy pieces (not pawns) the moved piece attacks from its new square, counting a check as one.
function targets({ chess, move }) {
  const them = move.color === 'w' ? 'b' : 'w';
  let n = 0;
  for (const row of chess.board()) for (const sq of row) {
    if (sq?.color === them && sq.type !== 'p' && chess.attackers(sq.square, move.color).includes(move.to)) n++;
  }
  return n;
}

export function habitsOf(card) {
  if (card.type || !card.played || !card.best) return [];
  const played = play(card.fen, card.played);
  const best = play(card.fen, card.best);
  if (!played || !best) return [];
  const habits = [];
  if (played.move.captured) {
    const reply = card.refutation && play(played.chess.fen(), card.refutation.split(' ')[0])?.move;
    const punished = reply && (reply.captured || reply.san.includes('+'));
    habits.push(punished ? HABITS.poisoned : best.move.captured ? null : HABITS.snap);
  }
  if (phaseOf(card.fen) === 'endgame' && best.move.piece === 'k' && played.move.piece !== 'k') habits.push(HABITS.passiveKing);
  if (best.move.san !== played.move.san) {
    const forcing = m => /[+#x]/.test(m.move.san) || targets(m) > 0;
    if (targets(best) >= 2 && targets(played) < 2) habits.push(HABITS.doubleThreat);
    else if (forcing(best) && !forcing(played)) habits.push(HABITS.forcing);
  }
  return habits.filter(Boolean);
}

// "Snap capture ×3, Passive king ×1": habits broken in game mistakes, most frequent first.
export function habitSummary(cards) {
  const counts = {};
  for (const c of cards) for (const h of habitsOf(c)) counts[h] = (counts[h] ?? 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]);
}

// Reminders for the side to move, only in positions where one of the habits is at stake.
export function checklist(fen, lastMove) {
  const chess = new Chess(fen);
  const captures = chess.moves({ verbose: true }).filter(m => m.captured);
  const items = [];
  if (chess.inCheck()) items.push('You are in check: list every way out (move, block, capture) before choosing.');
  if (lastMove?.captured) items.push(`They just took on ${lastMove.to}. Don't recapture on reflex: is there anything better first?`);
  else if (captures.length) items.push('A capture is available. Is there something better than taking? Keeping the tension is often stronger.');
  if (captures.length) items.push('Is the piece really free? What would your capturing piece stop defending, is anything pinned, and could a knight that moves defend from its new square?');
  if (phaseOf(fen) === 'endgame' && !chess.inCheck()) items.push('Endgame: can your king come toward the centre?');
  if (!items.length) return [];
  items.push('Can one move make two threats, or trap a piece? Then check their checks, captures and threats.');
  return items;
}
