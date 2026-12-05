// Checks a course file against Stockfish: every position legal, every solution move the
// engine's choice and clearly better than the alternatives, every defence the critical one.
// Usage: node scripts/verify-course.js src/courses/<file>.json [--depth 22]
import fs from 'node:fs';
import { Chess, validateFen } from 'chess.js';
import { Engine } from '../src/engine.js';

const file = process.argv[2];
const depth = Number(process.argv[process.argv.indexOf('--depth') + 1]) || 22;
// Scores are compared in centipawns from the mover's side, mates mapped above any material edge
// (mate in 1 > mate in 2 > +30.00), so "mate vs +7" counts as a real difference.
const TOLERANCE = 50;      // a solution move may be this many centipawns below the engine's best
const MATE_TOLERANCE = 250; // ...or, when the best move mates, a mate up to two moves slower
const UNIQUE_GAP = 150;    // the best non-accepted alternative must be at least this much worse
const course = JSON.parse(fs.readFileSync(file, 'utf8'));
const engine = new Engine();
const errors = [], warnings = [];

function pov(score, side) {
  const v = score.mate != null ? Math.sign(score.mate) * (100000 - Math.abs(score.mate) * 100) : Math.max(-3000, Math.min(3000, score.cp));
  return side === 'w' ? v : -v;
}
const tolerance = best => (best > 50000 ? MATE_TOLERANCE : TOLERANCE);
const fmt = s => (s.mate != null ? `M${s.mate}` : (s.cp / 100).toFixed(2));

async function scoreOf(fen, uci, lines) {
  const hit = lines.find(l => l.move === uci);
  if (hit) return hit.score;
  return (await engine.search(fen, `go depth ${depth} searchmoves ${uci}`, { MultiPV: 1 })).score;
}

async function checkLine(ex, where) {
  const chess = new Chess(ex.fen);
  const player = chess.turn();
  for (const [i, uci] of ex.solution.entries()) {
    const fen = chess.fen();
    const { lines } = await engine.search(fen, `go depth ${depth}`, { MultiPV: 4 });
    const side = chess.turn();
    const best = pov(lines[0].score, side);
    const played = pov(await scoreOf(fen, uci, lines), side);
    if (i % 2 === 0) {
      if (best - played > tolerance(best)) errors.push(`${where} move ${i + 1} ${uci}: engine prefers ${lines[0].move} (${fmt(lines[0].score)}), solution scores ${fmt(await scoreOf(fen, uci, lines))}`);
      const accepted = new Set([uci, ...(ex.accept?.[i] ?? [])]);
      const alt = lines.find(l => !accepted.has(l.move));
      if (alt && played - pov(alt.score, side) < UNIQUE_GAP) errors.push(`${where} move ${i + 1} ${uci}: not unique, ${alt.move} (${fmt(alt.score)}) is about as good; add it to accept or pick another position`);
    } else if (best - played > tolerance(best)) {
      errors.push(`${where} reply ${i + 1} ${uci}: not the critical defence, engine plays ${lines[0].move} (${fmt(lines[0].score)})`);
    }
    try { chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); }
    catch { errors.push(`${where} move ${i + 1} ${uci}: illegal`); return; }
  }
  await checkGoal(chess, player, ex.expect, where);
}

async function checkGoal(chess, player, expect, where) {
  if (!expect) return;
  if (expect === 'mate') { if (!chess.isCheckmate()) errors.push(`${where}: expected checkmate at the end`); return; }
  if (chess.isGameOver()) { if (expect !== 'draw' || !chess.isDraw()) errors.push(`${where}: game is over, expected ${expect}`); return; }
  const { score } = await engine.search(chess.fen(), `go depth ${depth}`, { MultiPV: 1 });
  const w = pov(score, player);
  const ok = expect === 'winning' ? w >= 300 : expect === 'draw' || expect === 'equal' ? Math.abs(w) <= 150 : true;
  if (!ok) errors.push(`${where}: expected ${expect}, engine says ${fmt(score)} (White's view)`);
}

for (const [li, lesson] of course.lessons.entries()) {
  if (!lesson.title || !lesson.text) errors.push(`lesson ${li + 1}: needs title and text`);
  for (const [ei, ex] of lesson.exercises.entries()) {
    const where = `"${lesson.title}" #${ei + 1}`;
    if (!validateFen(ex.fen).ok) { errors.push(`${where}: invalid FEN ${ex.fen}`); continue; }
    if (!ex.prompt) errors.push(`${where}: needs a prompt`);
    if ((ex.type ?? 'line') === 'line') {
      if (!ex.solution?.length) { errors.push(`${where}: needs a solution`); continue; }
      await checkLine(ex, where);
    } else if (ex.type === 'playout') {
      if (!['mate', 'draw'].includes(ex.goal)) errors.push(`${where}: playout goal must be mate or draw`);
      await checkGoal(new Chess(ex.fen), new Chess(ex.fen).turn(), ex.goal === 'mate' ? 'winning' : 'draw', where);
    } else errors.push(`${where}: unknown type ${ex.type}`);
    process.stdout.write('.');
  }
}

console.log(`\n${course.title}: ${course.lessons.reduce((n, l) => n + l.exercises.length, 0)} exercises checked at depth ${depth}`);
for (const w of warnings) console.log(`warn: ${w}`);
for (const e of errors) console.log(`FAIL: ${e}`);
console.log(errors.length ? `${errors.length} problem(s)` : 'All exercises verified.');
process.exit(errors.length ? 1 : 0);
