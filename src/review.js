// Spaced repetition for saved mistakes (Leitner boxes). A new card is due at once;
// each correct answer moves it up a box and pushes the next review further out,
// a wrong answer sends it back to box 0 so it comes straight back.
const DAY = 24 * 60 * 60 * 1000;
export const INTERVAL_DAYS = [1, 3, 7, 16, 35];

export function schedule(card, correct, now = Date.now()) {
  if (!correct) return { box: 0, due: new Date(now).toISOString() };
  const box = Math.min((card.box ?? 0) + 1, INTERVAL_DAYS.length);
  return { box, due: new Date(now + INTERVAL_DAYS[box - 1] * DAY).toISOString() };
}

export const dueCards = (cards, now = Date.now()) =>
  cards.filter(c => new Date(c.due ?? 0).getTime() <= now).sort((a, b) => new Date(a.due ?? 0) - new Date(b.due ?? 0));

// "Hanging piece ×3, King safety ×1": the themes Claude tagged, most frequent first.
export function themeSummary(cards) {
  const counts = {};
  for (const c of cards) if (c.theme) counts[c.theme] = (counts[c.theme] || 0) + 1;
  return Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([t, n]) => `${t} ×${n}`).join(', ');
}
