// Classifies a move by how much it lowered the mover's winning chances.
// Uses the same win% curve and thresholds as lichess, so a drop from +8 to +5
// (still winning) is not called a blunder, while +0.5 to -2.5 is.

// Engine score (centipawns, or mate in N) from White's view -> White's win chance 0..100.
export function winPercent({ cp, mate }) {
  if (mate != null) return mate > 0 ? 100 : 0;
  return 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
}

// before/after: scores from White's view; color: 'w' | 'b' (the side that moved).
export function judgeMove(before, after, color) {
  const sign = color === 'w' ? 1 : -1;
  const drop = sign * (winPercent(before) - winPercent(after));
  // lichess uses 0.3/0.2/0.1 on a -1..1 scale, which is 15/10/5 points of win%.
  const verdict = drop >= 15 ? 'blunder' : drop >= 10 ? 'mistake' : drop >= 5 ? 'inaccuracy' : null;
  return { drop: Math.round(drop), verdict };
}

export function formatScore({ cp, mate }) {
  if (mate != null) return `${mate > 0 ? '' : '-'}M${Math.abs(mate)}`;
  return `${cp >= 0 ? '+' : ''}${(cp / 100).toFixed(2)}`;
}
