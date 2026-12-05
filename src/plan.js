// Turns saved mistakes and course progress into a short, ranked study plan. Pure: no I/O.
import { Chess } from 'chess.js';
import { OPENINGS } from './openings.js';
import { dueCards } from './review.js';

const WEIGHT = { blunder: 3, mistake: 2, inaccuracy: 1 };

// Where to send the player for each kind of weakness: a course and the lesson to start looking from.
const TRAINING = {
  'Hanging piece': ['thinking', 1],
  'Missed opponent threat': ['thinking', 0],
  'Calculation error': ['thinking', 2],
  'Missed tactic': ['tactics', 0],
  'King safety': ['checkmates', 0],
  'Endgame technique': ['endgames', 0],
};
const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
const DAY = 24 * 60 * 60 * 1000;
const TREND_DAYS = 14;

export function phaseOf(fen) {
  const [board, , , , , move] = fen.split(' ');
  if (Number(move) <= 12) return 'opening';
  return (board.match(/[nbrqNBRQ]/g) ?? []).length <= 6 ? 'endgame' : 'middlegame';
}

function tryMove(chess, move) {
  try { return chess.move(move); } catch { return null; }
}

// The same position with the other side to move, to ask "could the opponent already do this?".
function passTurn(fen) {
  const f = fen.split(' ');
  f[1] = f[1] === 'w' ? 'b' : 'w';
  f[3] = '-';
  try { return new Chess(f.join(' ')); } catch { return null; } // e.g. the side to move was in check
}

// Names the mistake from the engine's evidence (the punishing reply and the best move), not from an LLM.
export function classify(card) {
  const phase = phaseOf(card.fen);
  if (phase === 'endgame') return 'Endgame technique';
  const after = new Chess(card.fen);
  if (!tryMove(after, card.played)) return null;
  const me = card.color;
  const reply = tryMove(after, card.refutation?.split(' ')[0] ?? '');
  if (reply?.san.includes('#')) return 'King safety';
  if (reply?.captured) {
    after.undo();
    const undefended = !after.attackers(reply.to, me).length;
    if (undefended || VALUE[reply.captured] > VALUE[reply.piece]) {
      const couldAlready = passTurn(card.fen);
      return couldAlready && tryMove(couldAlready, { from: reply.from, to: reply.to, promotion: 'q' }) ? 'Missed opponent threat' : 'Hanging piece';
    }
  }
  if (reply?.san.includes('+')) return 'King safety';
  const best = tryMove(new Chess(card.fen), card.best);
  if (best && /[x+#]/.test(best.san) && !/[x+#]/.test(card.played)) return 'Missed tactic';
  return phase === 'opening' ? 'Opening principles' : 'Calculation error';
}

// Mistakes of each kind per 100 of the player's moves, in the last two weeks and the two weeks before.
function trend(games, activity, weakness, now) {
  const window = (from, to) => {
    const inRange = d => d >= from && d < to;
    const moves = Object.entries(activity).filter(([day]) => inRange(new Date(day).getTime())).reduce((n, [, m]) => n + m, 0);
    const count = games.filter(c => inRange(new Date(c.date).getTime()) && classify(c) === weakness).length;
    return moves >= 50 ? Math.round((count / moves) * 1000) / 10 : null; // too few moves to say anything
  };
  const t = now.getTime();
  return { recent: window(t - TREND_DAYS * DAY, t + DAY), before: window(t - 2 * TREND_DAYS * DAY, t - TREND_DAYS * DAY) };
}

// The practice line for a mistake's opening name, which may be just the family ("Sicilian Defence").
const openingLine = name => name && OPENINGS.find(o => o.name === name || o.name.startsWith(`${name}:`));

export function analyse({ cards, progress = {}, activity = {}, courses = [], now = new Date() }) {
  const games = cards.filter(c => !c.type); // course misses and book deviations are not game mistakes
  const weaknesses = {};
  const openings = {};
  for (const c of games) {
    const w = WEIGHT[c.verdict] ?? 1;
    const k = classify(c);
    if (k) weaknesses[k] = (weaknesses[k] ?? 0) + w;
    if (phaseOf(c.fen) === 'opening' && c.opening) {
      openings[c.opening] ??= { score: 0, color: c.color };
      openings[c.opening].score += w;
    }
  }
  const ranked = Object.entries(weaknesses).sort((a, b) => b[1] - a[1]);

  const actions = [];
  const due = dueCards(cards, now).length;
  if (due) actions.push({ kind: 'review', count: due });
  for (const [weakness] of ranked) {
    if (actions.length >= 3) break;
    if (weakness === 'Opening principles') {
      const [name, { color }] = Object.entries(openings).sort((a, b) => b[1].score - a[1].score)[0] ?? [null, {}];
      const line = openingLine(name);
      if (line && !actions.some(a => a.opening === line.name)) actions.push({ kind: 'opening', opening: line.name, color, weakness });
      continue;
    }
    const target = TRAINING[weakness];
    const lesson = target && nextLesson(courses, progress, ...target);
    if (lesson && !actions.some(a => a.course === lesson.course && a.lesson === lesson.lesson)) actions.push({ kind: 'lesson', ...lesson, weakness });
  }
  if (!actions.length) actions.push({ kind: 'play' });

  return {
    games: games.length,
    weaknesses: ranked.map(([name, score]) => ({ name, score, per100Moves: trend(games, activity, name, now) })),
    openings: Object.entries(openings).map(([name, o]) => ({ name, score: o.score })).sort((a, b) => b.score - a.score),
    courses: courses.map(c => ({ title: c.title, ...courseCounts(c, progress) })),
    actions,
  };
}

// First lesson from `from` on (wrapping) that still has an exercise not solved cleanly.
function nextLesson(courses, progress, courseId, from) {
  const course = courses.find(c => c.id === courseId);
  if (!course) return null;
  const n = course.lessons.length;
  for (let i = 0; i < n; i++) {
    const li = (from + i) % n;
    if (course.lessons[li].exercises.some((_, ei) => progress[`${courseId}/${li}/${ei}`] !== 'solved'))
      return { course: courseId, lesson: li, title: course.lessons[li].title };
  }
  return null;
}

function courseCounts(course, progress) {
  const results = Object.entries(progress).filter(([k]) => k.startsWith(`${course.id}/`)).map(([, v]) => v);
  return { solved: results.filter(v => v === 'solved').length, missed: results.filter(v => v === 'missed').length,
    total: course.lessons.reduce((n, l) => n + l.exercises.length, 0) };
}

// The player's own instances of one weakness, for the research prompt.
export function examplesOf(cards, weakness, limit = 5) {
  return cards.filter(c => !c.type && classify(c) === weakness).slice(-limit).map(c =>
    `- ${c.opening ?? 'unknown opening'}, ${phaseOf(c.fen)}, as ${c.color === 'w' ? 'White' : 'Black'}: played ${c.played} (${c.verdict}, eval ${c.evalBefore} to ${c.evalAfter}); engine preferred ${c.best}; punished by ${c.refutation}`);
}
