// Rating estimate from results against Stockfish levels with a known Elo, plus game accuracy. Pure: no I/O.
// Method: a Bayesian performance rating. Each result is scored with the Elo expected-score curve,
// combined with a broad prior around the player's stated rating, and the posterior is read off a grid.

export const PRIOR = { mean: 1450, sd: 400 }; // stated chess.com rapid ~1400-1500; wide so a few games move it

export const levelElo = name => Number(name?.match(/^Elo (\d+)$/)?.[1]) || null;

const expected = (r, opp) => 1 / (1 + 10 ** ((opp - r) / 400));

// Only unassisted games against a level with a known Elo count.
export const ratedGames = games => games.filter(g => !g.assisted && levelElo(g.level));

export function estimate(games, prior = PRIOR) {
  const counted = ratedGames(games);
  const grid = [];
  for (let r = 400; r <= 3000; r += 5) {
    let logp = -((r - prior.mean) ** 2) / (2 * prior.sd ** 2);
    for (const g of counted) {
      const e = expected(r, levelElo(g.level));
      logp += g.result * Math.log(e) + (1 - g.result) * Math.log(1 - e); // a draw counts as half a win, half a loss
    }
    grid.push([r, logp]);
  }
  const top = Math.max(...grid.map(([, l]) => l));
  const weights = grid.map(([r, l]) => [r, Math.exp(l - top)]);
  const total = weights.reduce((s, [, w]) => s + w, 0);
  const quantile = q => {
    let acc = 0;
    for (const [r, w] of weights) if ((acc += w / total) >= q) return r;
    return 3000;
  };
  const mean = weights.reduce((s, [r, w]) => s + r * w, 0) / total;
  return { rating: Math.round(mean / 5) * 5, low: quantile(0.05), high: quantile(0.95), games: counted.length };
}

// The estimate after each counted game, to show how it moves over time.
export function history(games) {
  const counted = ratedGames(games);
  return counted.map((g, i) => ({ date: g.date, ...estimate(counted.slice(0, i + 1)) }));
}

// lichess's per-move accuracy from the drop in win% (0-100); the game value here is a plain mean.
export const moveAccuracy = drop => Math.min(100, Math.max(0, 103.1668 * Math.exp(-0.04354 * Math.max(0, drop)) - 3.1669));
export const gameAccuracy = drops => (drops.length ? Math.round(drops.reduce((s, d) => s + moveAccuracy(d), 0) / drops.length) : null); // shortcut: lichess also weights by volatility and uses a harmonic mean; switch if comparing numbers with lichess
