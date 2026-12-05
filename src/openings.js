// Main lines of the major openings, in SAN from the start position.
// Shared by the browser (book play, naming) and the tests (legality check).
export const OPENINGS = [
  { name: 'Italian Game: Giuoco Piano', idea: 'Quick development, aim at f7, slow build-up with c3 and d3 before d4.',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d3 d6 O-O O-O' },
  { name: 'Italian Game: Two Knights', idea: 'Black counterattacks e4 instead of copying with ...Bc5.',
    moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 d3 Be7 O-O O-O Re1 d6' },
  { name: 'Ruy Lopez: Closed', idea: 'Pressure the e5 defender; a long manoeuvring game with c3, d4 and Nbd2-f1-g3.',
    moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O h3' },
  { name: 'Ruy Lopez: Berlin Defence', idea: 'Black trades into a solid queenless middlegame with the bishop pair.',
    moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4 d4 Nd6 Bxc6 dxc6 dxe5 Nf5 Qxd8+ Kxd8' },
  { name: 'Scotch Game', idea: 'White opens the centre at once with d4 and frees the pieces.',
    moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6 Nxc6 bxc6 e5 Qe7 Qe2 Nd5 c4' },
  { name: 'Petrov Defence', idea: 'Symmetrical and solid: Black counterattacks e4 rather than defending e5.',
    moves: 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5 Bd3 Nc6 O-O Be7' },
  { name: 'Vienna Game', idea: 'Nc3 first keeps the f4 break available to attack the centre.',
    moves: 'e4 e5 Nc3 Nf6 f4 d5 fxe5 Nxe4 Nf3 Be7 d4 O-O' },
  { name: "King's Gambit Accepted", idea: 'White gives a pawn for fast development and the open f-file.',
    moves: 'e4 e5 f4 exf4 Nf3 g5 h4 g4 Ne5 Nf6 Bc4 d5' },
  { name: 'Sicilian Defence: Najdorf', idea: '...a6 controls b5 and prepares ...e5 or ...e6 with queenside play.',
    moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3 Be7 Qd2 O-O' },
  { name: 'Sicilian Defence: Dragon', idea: 'Fianchetto on the long diagonal; races of opposite-side attacks.',
    moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6 Bc4' },
  { name: 'Sicilian Defence: Alapin', idea: 'c3 prepares d4 to build a full pawn centre and avoid open Sicilian theory.',
    moves: 'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4 Nf3 Nc6 cxd4 d6 Bc4' },
  { name: 'French Defence: Advance', idea: 'White grabs space; Black hits the d4 base of the chain with ...c5 and ...Qb6.',
    moves: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3 Qb6 a3 c4 Nbd2' },
  { name: 'French Defence: Winawer', idea: 'Black pins Nc3 and gives the bishop to damage White\'s pawns.',
    moves: 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3 Ne7 Qg4' },
  { name: 'Caro-Kann: Classical', idea: 'Black develops the light-squared bishop before ...e6 and stays very solid.',
    moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5 Ng3 Bg6 h4 h6 Nf3 Nd7 h5 Bh7' },
  { name: 'Caro-Kann: Advance', idea: 'White grabs space; Black gets the bishop out to f5 then strikes with ...c5.',
    moves: 'e4 c6 d4 d5 e5 Bf5 Nf3 e6 Be2 c5 Be3 Nd7 O-O' },
  { name: 'Scandinavian Defence', idea: 'Black challenges e4 at once; the queen retreats to a5 with tempo-safe development.',
    moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5 d4 Nf6 Nf3 c6 Bc4 Bf5 Bd2 e6' },
  { name: 'Pirc Defence', idea: 'Black lets White build a centre, then undermines it from a fianchetto.',
    moves: 'e4 d6 d4 Nf6 Nc3 g6 Be3 Bg7 Qd2 c6 f3 b5' },
  { name: "Queen's Gambit Declined", idea: 'Black keeps the d5 strongpoint and develops solidly behind it.',
    moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3 Nbd7 Rc1 c6 Bd3 dxc4 Bxc4' },
  { name: "Queen's Gambit Accepted", idea: 'Black takes c4 and hits back with ...c5 while White recovers the pawn.',
    moves: 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6' },
  { name: 'Slav Defence', idea: '...c6 supports d5 without blocking the c8 bishop.',
    moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5 e3 e6 Bxc4 Bb4 O-O' },
  { name: 'London System', idea: 'A set-up: Bf4, e3, c3 and a solid pyramid, playable against almost anything.',
    moves: 'd4 d5 Bf4 Nf6 e3 e6 Nf3 c5 c3 Nc6 Nbd2 Bd6 Bg3 O-O Bd3' },
  { name: "King's Indian Defence", idea: 'Black concedes the centre, then attacks it with ...e5 and a kingside pawn storm.',
    moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5 O-O Nc6 d5 Ne7' },
  { name: 'Nimzo-Indian Defence', idea: 'Black pins Nc3 to fight for e4 and may double White\'s pawns.',
    moves: 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O Bd3 d5 Nf3 c5 O-O' },
  { name: 'Grünfeld Defence', idea: 'Black invites a big centre, then attacks it with ...c5 and the g7 bishop.',
    moves: 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7 Nf3 c5 Be3' },
  { name: 'Catalan Opening', idea: 'The g2 bishop pressures the long diagonal; White often regains c4 later.',
    moves: 'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O dxc4 Qc2 a6 Qxc4 b5' },
  { name: 'Dutch Defence: Leningrad', idea: 'Black grabs e4 with ...f5 and plays a King\'s Indian-style fianchetto.',
    moves: 'd4 f5 g3 Nf6 Bg2 g6 Nf3 Bg7 O-O O-O c4 d6 Nc3' },
  { name: 'English Opening: Reversed Sicilian', idea: 'A Sicilian with an extra tempo for White; play on the light squares.',
    moves: 'c4 e5 Nc3 Nf6 Nf3 Nc6 g3 d5 cxd5 Nxd5 Bg2 Nb6 O-O Be7' },
].map(o => ({ ...o, moves: o.moves.split(' ') }));

// Name of the opening the game follows deepest. When several lines tie, fall back to
// their shared family ("Sicilian Defence"), or null if they are different openings.
export function nameOpening(history) {
  let best = [], bestLen = 0;
  for (const o of OPENINGS) {
    let n = 0;
    while (n < history.length && n < o.moves.length && o.moves[n] === history[n]) n++;
    if (n > bestLen) { best = [o]; bestLen = n; } else if (n === bestLen && n > 0) best.push(o);
  }
  if (bestLen < 2) return null;
  if (best.length === 1) return best[0].name;
  const families = new Set(best.map(o => o.name.split(':')[0]));
  return families.size === 1 ? [...families][0] : null;
}
