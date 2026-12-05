import { Chessground } from 'chessground';
import { Chess } from 'chess.js';
import { OPENINGS, nameOpening } from '/src/openings.js';
import { judgeMove, formatScore, winPercent } from '/src/judge.js';
import { schedule, dueCards, themeSummary, INTERVAL_DAYS } from '/src/review.js';
import { habitsOf, habitSummary, checklist } from '/src/habits.js';
import { pvToSan, playLine, sanList, parseTagged } from '/src/moves.js';

const $ = id => document.getElementById(id);

async function api(path, body) {
  const res = await fetch(path, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error);
  return data;
}

const colorName = c => (c === 'w' ? 'white' : 'black');
const uciToMove = uci => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });
const GLYPH = { inaccuracy: '?!', mistake: '?', blunder: '??' };
const article = verdict => (verdict === 'inaccuracy' ? 'an' : 'a');


let chess = new Chess();
let color = 'w';
let opening = null;    // opening being learned ({ name, idea, moves })
let book = null;       // its SAN moves
let game = 0;          // bumped on every new game so late async results are dropped
let resigned = false;
let beforeEval = null; // analysis (promise) of the position the player is about to move in
let drill = null;      // saved mistake being reviewed
let cards = [];        // all saved mistakes
let marks = [];        // per ply of this game: the mistake found there, if any
let viewing = false;   // FEN of an earlier position the board is showing for review, or false
let quality = null;    // promise: Map "e2e4" -> square class, for the move-quality colours
let hintStep = 0;      // 0 none, 1 piece shown, 2 move shown
let adaptedGame = -1;  // the game whose result already moved the adaptive level
let courses = [];      // loaded course files
let exercise = null;   // course exercise in progress: { course, lesson, li, ei, ex, step, missed, moves, card }
let progress = {};      // "course/lesson/exercise" -> solved | missed, saved in data/profile.json
let rated = null;       // this game, if it can count toward the rating: { level, drops, assisted }
let planToken = null;   // set while the coach panel shows the study plan

// Adaptive opponent: the level moves up after a win and down after a loss.
const ADAPTIVE = 'adaptive';
let adaptiveLevel = 3;
const opponentLevel = () => ($('level').value === ADAPTIVE ? adaptiveLevel : Number($('level').value));

const ground = Chessground($('board'), {
  movable: { free: false, events: { after: (from, to) => onUserMove(from, to) } },
  premovable: { enabled: false },
  drawable: { enabled: true }, // right-click drag draws an arrow, right-click a square circles it, left-click clears
  events: { select: key => showQuality(key) },
});

// A small board that plays a line through when you hover over it: coach lines, engine lines and the scoresheet.
const previewBox = Object.assign(document.createElement('div'), { className: 'preview', hidden: true });
document.body.append(previewBox);
const previewBoard = Chessground(previewBox, { viewOnly: true, coordinates: false, animation: { duration: 250 } });
let previewTimer = null;

function hidePreview() {
  clearInterval(previewTimer);
  previewBox.hidden = true;
}

function showPreview(el, fen, steps) {
  clearInterval(previewTimer);
  const r = el.getBoundingClientRect();
  const size = previewBox.offsetWidth || 242; // 0 while hidden
  previewBox.style.left = `${Math.max(8, Math.min(r.left, document.documentElement.clientWidth - size - 8))}px`;
  previewBox.style.top = `${r.bottom + size + 12 < innerHeight ? r.bottom + 6 : r.top - size - 6}px`;
  previewBox.hidden = false;
  previewBoard.set({ fen, lastMove: undefined, orientation: color === 'b' ? 'black' : 'white' });
  previewBoard.redrawAll(); // it was hidden, so chessground has to measure it again
  let i = 0;
  previewTimer = setInterval(() => {
    if (i === steps.length) return clearInterval(previewTimer); // stays on the final position
    const { fen: next, lastMove } = steps[i++];
    previewBoard.set({ fen: next, lastMove });
  }, 700);
}

// Hovering el previews the line; steps come from playLine, so they are known to be legal.
function previewOnHover(el, fen, steps) {
  el.addEventListener('mouseenter', () => showPreview(el, fen, steps));
  el.addEventListener('mouseleave', hidePreview);
}

// A line of moves as a hoverable chip, or plain text if it isn't legal from fen.
function lineChip(fen, line) {
  const steps = playLine(fen, sanList(line));
  if (!steps) return document.createTextNode(line);
  const chip = Object.assign(document.createElement('span'), { className: 'line-chip', textContent: line, tabIndex: 0 });
  previewOnHover(chip, fen, steps);
  chip.addEventListener('focus', () => showPreview(chip, fen, steps));
  chip.addEventListener('blur', hidePreview);
  return chip;
}

// Colours the squares the picked-up piece can go to: green good, amber dubious, red losing.
async function showQuality(from) {
  const q = quality && (await quality.catch(() => null));
  if (!q || viewing || ground.state.selected !== from) return;
  const custom = new Map();
  for (const [uci, cls] of q) if (uci.startsWith(from)) custom.set(uci.slice(2, 4), cls);
  ground.set({ highlight: { custom } });
}

async function loadQuality(fen, side) {
  const lines = await api('/api/move-quality', { fen });
  const best = lines[0].score;
  return new Map(lines.map(l => {
    const { verdict } = judgeMove(best, l.score, side);
    return [l.move.slice(0, 4), !verdict ? 'q-good' : verdict === 'inaccuracy' ? 'q-dubious' : 'q-bad'];
  }));
}

const helpAllowed = () => !drill && !exercise && chess.turn() === color && !viewing && !chess.isGameOver() && !resigned;

function sync() {
  viewing = false;
  const dests = new Map();
  for (const m of chess.moves({ verbose: true })) dests.set(m.from, [...(dests.get(m.from) || []), m.to]);
  const last = chess.history({ verbose: true }).at(-1);
  ground.setAutoShapes([]);
  hintStep = 0;
  ground.set({
    highlight: { custom: new Map() },
    fen: chess.fen(),
    turnColor: colorName(chess.turn()),
    lastMove: last && [last.from, last.to],
    check: chess.inCheck(),
    movable: { color: chess.turn() === color && !resigned ? colorName(color) : undefined, dests },
  });
  renderSheet();
}

function showEval(score) {
  $('eval').textContent = formatScore(score);
  $('evalfill').style.height = `${winPercent(score)}%`;
}

const inBook = () => book && chess.history().every((san, i) => san === book[i]);

function setStatus(text, action) {
  $('status').replaceChildren(text);
  if (action) {
    const b = document.createElement('button');
    b.className = 'link';
    b.textContent = action.label;
    b.onclick = action.onClick;
    $('status').append(' ', b);
  }
}

function gameOverText() {
  if (chess.isCheckmate()) return `Checkmate. ${chess.turn() === color ? 'You lost' : 'You won'}.`;
  if (chess.isDraw()) return 'Draw.';
  return null;
}

// Stockfish's top three lines for the current position, when the player has turned them on.
let linesFor = null;
async function showLines() {
  const fen = chess.fen();
  linesFor = fen;
  $('lines').hidden = !$('show-lines').checked;
  if ($('lines').hidden) return;
  $('lines').replaceChildren(Object.assign(document.createElement('li'), { textContent: 'Thinking…' }));
  const lines = await api('/api/lines', { fen }).catch(() => []);
  if (linesFor !== fen) return; // the position moved on
  $('lines').replaceChildren(...lines.map(l => {
    const li = document.createElement('li');
    const score = Object.assign(document.createElement('b'), { textContent: formatScore(l.score) });
    li.append(score, ' ', lineChip(fen, pvToSan(fen, l.pv, 12)));
    return li;
  }));
}

// Board-only reminders (no engine) in positions where one of the thinking habits is at stake.
function showChecklist() {
  const items = $('show-checklist').checked && chess.turn() === color && !chess.isGameOver() && !viewing && !resigned
    ? checklist(chess.fen(), chess.history({ verbose: true }).at(-1)) : [];
  $('checklist').hidden = !items.length;
  $('checklist').replaceChildren(...items.map(text => Object.assign(document.createElement('li'), { textContent: text })));
}

function afterPositionChange() {
  showLines();
  showChecklist();
  $('opening-name').textContent = nameOpening(chess.history()) || '';
  const over = gameOverText();
  updateTools();
  if (over) { recordGame(); return setStatus(`${over}${adapt()}`, { label: 'New game', onClick: () => startGame() }); }
  if (chess.turn() === color) {
    setStatus('Your move.');
    const g = game;
    quality = $('show-quality').checked && !drill ? loadQuality(chess.fen(), color) : null;
    const fen = chess.fen();
    beforeEval = api('/api/analyze', { fen });
    beforeEval.then(a => {
      if (g !== game || exercise) return;
      showEval(a.score);
      if (chess.fen() === fen) api('/api/prefetch', { fen }).catch(() => {}); // so judging your move is instant if it's a top move
    }, () => {});
  } else {
    engineTurn();
  }
}

async function engineTurn() {
  const g = game;
  setStatus('Opponent is thinking…');
  const ply = chess.history().length;
  let move;
  if (exercise && (exercise.ex.type ?? 'line') === 'line') {
    await new Promise(r => setTimeout(r, 450)); // let the student see their move land first
    move = uciToMove(exercise.ex.solution[exercise.step++]);
  } else if (exercise) {
    try { move = uciToMove((await api('/api/move', { fen: chess.fen(), level: $('level').options.length - 2 })).bestmove); }
    catch (e) { return setStatus(`The engine stopped responding (${e.message}).`); }
  } else if (inBook() && ply < book.length) {
    move = book[ply];
  } else {
    try {
      move = uciToMove((await api('/api/move', { fen: chess.fen(), level: opponentLevel() })).bestmove);
    } catch (e) { return setStatus(`The engine stopped responding (${e.message}). Restart the app with npm start.`); }
  }
  if (g !== game) return;
  chess.move(move);
  sync();
  if (exercise && (exercise.ex.type ?? 'line') === 'line' && exercise.step >= exercise.ex.solution.length) return finishExercise(true);
  afterPositionChange();
  if (exercise?.ex.type === 'playout') checkPlayout();
}

// Returns a note about the new level, and saves it, when an adaptive game ends.
function adapt() {
  if ($('level').value !== ADAPTIVE || drill || adaptedGame === game || !(chess.isCheckmate() || resigned)) return '';
  adaptedGame = game;
  const won = !resigned && chess.turn() !== color;
  adaptiveLevel = Math.max(0, Math.min($('level').options.length - 2, adaptiveLevel + (won ? 1 : -1)));
  api('/api/profile', { adaptiveLevel }).catch(() => {});
  labelAdaptive();
  return ` Next opponent: ${$('level').options[adaptiveLevel].text}.`;
}

function labelAdaptive() {
  $('level').querySelector(`option[value="${ADAPTIVE}"]`).text = `Adaptive, now ${$('level').options[adaptiveLevel].text}`;
}

function updateTools() {
  const yourTurn = helpAllowed();
  $('hint').disabled = !yourTurn;
  $('hint').textContent = hintStep === 1 ? 'Show the move' : 'Hint';
  $('takeback').disabled = viewing || !!exercise || resigned || chess.history().length < (chess.turn() === color ? 2 : 1);
  $('resign').disabled = viewing || !!exercise || !!drill || resigned || chess.isGameOver();
  $('play-on').disabled = !viewing && chess.isGameOver();
}

function resign() {
  if (!confirm('Resign this game? It counts as a loss.')) return;
  game++; // drops the opponent's reply and any analysis still on its way
  resigned = true;
  sync();
  showChecklist();
  recordGame();
  setStatus(`You resigned.${adapt()}`, { label: 'New game', onClick: () => startGame() });
  updateTools();
}

// Turns whatever is on the board (game, lesson, exercise, review) into a normal game, playing the side to move.
function playOn() {
  const fen = viewing || chess.fen();
  drill = null;
  newGame({ fen });
  coachSay(`Playing on from here as ${sideName(color)} against ${$('level').selectedOptions[0].text}. Mistakes are marked as usual.`);
}

// Two steps, so you still find the move yourself: first which piece, then the move itself.
async function giveHint() {
  if (rated) rated.assisted = true;
  const g = game;
  const { bestmove } = await beforeEval;
  if (g !== game || !helpAllowed()) return;
  hintStep++;
  const [from, to] = [bestmove.slice(0, 2), bestmove.slice(2, 4)];
  ground.setAutoShapes(hintStep === 1 ? [{ orig: from, brush: 'blue' }] : [{ orig: from, dest: to, brush: 'blue' }]);
  if (hintStep === 2) { hintStep = 0; $('hint').disabled = true; $('hint').textContent = 'Hint'; }
  else $('hint').textContent = 'Show the move';
}

// Takes back your last move (and the reply to it, if the opponent already answered).
function takeBack() {
  if (rated) rated.assisted = true;
  game++; // drops any engine reply still on its way
  chess.undo();
  if (chess.turn() !== color) chess.undo();
  marks.length = chess.history().length;
  sync();
  afterPositionChange();
}

// The scoresheet: every move of the game, numbered like a paper scoresheet, with ?!/?/?? marks.
function renderSheet() {
  const history = chess.history();
  const verbose = chess.history({ verbose: true });
  const startFen = chess.history({ verbose: true })[0]?.before ?? chess.fen();
  const [, side, , , , num] = startFen.split(' ');
  const cells = side === 'b' ? [null, ...history] : history; // a review position can start with Black to move
  const offset = side === 'b' ? -1 : 0;
  const rows = [];
  for (let i = 0; i < cells.length; i += 2) {
    const li = document.createElement('li');
    const n = document.createElement('span');
    n.className = 'num';
    n.textContent = `${Number(num) + i / 2}.`;
    li.append(n);
    for (const j of [i, i + 1]) {
      const cell = sheetCell(cells[j], j + offset);
      const mv = verbose[j + offset];
      if (mv) previewOnHover(cell, mv.before, [{ fen: mv.after, lastMove: [mv.from, mv.to] }]);
      li.append(cell);
    }
    rows.push(li);
  }
  $('sheet').replaceChildren(...rows);
  $('sheet').scrollTop = $('sheet').scrollHeight;
}

function sheetCell(san, ply) {
  const mark = marks[ply];
  if (!mark) {
    const span = document.createElement('span');
    span.className = 'mv';
    span.textContent = san ?? (ply < 0 ? '…' : '');
    return span;
  }
  const b = document.createElement('button');
  b.className = `mv marked ${mark.verdict}`;
  b.textContent = `${san}${GLYPH[mark.verdict]}`;
  b.title = `${mark.verdict}: review with the coach`;
  b.onclick = () => askWhy(mark);
  return b;
}

async function onUserMove(from, to) {
  const g = game;
  const fenBefore = chess.fen();
  const ply = chess.history().length;
  const wasInBook = inBook();
  const before = beforeEval;
  const isDrill = drill;
  drill = null;
  // shortcut: always promotes to a queen; add a picker if underpromotion ever matters.
  const move = chess.move({ from, to, promotion: 'q' });
  sync();
  if (exercise) return exerciseMove(move);
  if (wasInBook && ply < book.length) {
    if (move.san !== book[ply]) {
      coachSay(`You left the ${opening.name} line: the book move was ${book[ply]}. It's saved for review.`);
      saveMistake({ type: 'book', fen: fenBefore, color, played: move.san, expected: book[ply], opening: opening.name, idea: opening.idea });
    } else if (ply + 2 >= book.length) coachSay(`That's the end of the ${opening.name} line. Play on against the engine.`);
  }
  const fenAfter = chess.fen();
  const openingName = nameOpening(chess.history());
  const gameOver = chess.isGameOver();
  afterPositionChange();
  if (isDrill?.type === 'book') {
    const correct = move.san === isDrill.expected;
    return grade(isDrill, correct, correct ? `Right, ${move.san} is the book move.` : `The book move here is ${isDrill.expected}, not ${move.san}.`);
  }
  if (gameOver) return; // nothing to judge once the game has ended

  let b, a;
  try { [b, a] = await Promise.all([before, api('/api/analyze', { fen: fenAfter })]); }
  catch (e) { return coachSay(`Couldn't analyse ${move.san}: ${e.message}`); }
  if (g !== game) return;

  const { drop, verdict } = judgeMove(b.score, a.score, color);
  if (!isDrill) {
    api('/api/profile', { movesPlayed: 1 }).catch(() => {}); // counts moves, for mistakes per 100 moves
    rated?.drops.push(drop);
  }
  const best = pvToSan(fenBefore, [b.bestmove], 1);
  if (isDrill) {
    grade(isDrill, !verdict, !verdict
      ? `Good: ${move.san} holds the position (the engine's choice was ${best}).`
      : `${move.san} still loses ${drop}% win chance. The engine plays ${best}.`);
  }
  if (!verdict) return;

  const mistake = {
    fen: fenBefore, color, played: move.san, playedUci: from + to, verdict, drop,
    evalBefore: formatScore(b.score), evalAfter: formatScore(a.score),
    best, bestUci: b.bestmove,
    bestLine: pvToSan(fenBefore, b.pv),
    refutation: pvToSan(fenAfter, a.pv),
    opening: openingName,
  };
  marks[ply] = mistake;
  if (!viewing) renderSheet();
  // The best move stays hidden until you've had a go at explaining the mistake yourself.
  if (!isDrill) {
    coachSay(`${move.san}${GLYPH[verdict]} cost ${drop}% win chance. Click it in the scoresheet when you want to go through it.`);
    saveMistake(mistake);
  }
}

async function saveMistake(m) {
  try { m.id = (await api('/api/mistakes', m)).id; } catch { return; }
  loadMistakes();
}

function coachSay(text) {
  planToken = null;
  $('guess-form').hidden = true;
  $('coach').textContent = text;
}

// Shows the position before the mistake, without the answer, and asks for the player's own take first.
function askWhy(m) {
  viewing = m.fen;
  $('checklist').hidden = true;
  ground.set({ highlight: { custom: new Map() } });
  updateTools();
  ground.setAutoShapes(m.playedUci ? [{ orig: m.playedUci.slice(0, 2), dest: m.playedUci.slice(2, 4), brush: 'red' }] : []);
  ground.set({ fen: m.fen, lastMove: undefined, check: false, movable: { color: undefined } });
  if (m.evalBefore) $('eval').textContent = m.evalBefore;
  setStatus(`Position before ${m.played}${GLYPH[m.verdict] ?? ''}`, { label: 'Back to the game', onClick: () => { sync(); afterPositionChange(); } });
  coachSay(`${m.played} was ${article(m.verdict)} ${m.verdict}. Look at the board before reading on.`);
  $('guess').value = '';
  $('guess-form').hidden = false;
  $('guess').focus();
  $('guess-form').onsubmit = e => { e.preventDefault(); explainMistake(m, $('guess').value.trim()); };
}

async function explainMistake(m, guess) {
  $('guess-form').hidden = true;
  if (viewing && m.bestUci) ground.setAutoShapes([
    { orig: m.playedUci.slice(0, 2), dest: m.playedUci.slice(2, 4), brush: 'red' },
    { orig: m.bestUci.slice(0, 2), dest: m.bestUci.slice(2, 4), brush: 'green' },
  ]);
  const starts = { before: m.fen, after: playLine(m.fen, [m.played])?.[0].fen };
  const engine = [`Best was ${m.best} (green arrow). Engine line: `, lineChip(m.fen, m.bestLine)];
  const sent = document.createElement('details');
  sent.className = 'claude-sent';
  const summary = document.createElement('summary');
  const request = document.createElement('pre');
  const reply = document.createElement('div');
  sent.append(summary, request);
  $('coach').replaceChildren(...engine, '\n\n', sent, reply);
  const start = performance.now();
  const status = word => (summary.textContent = `Claude ${word} · ${((performance.now() - start) / 1000).toFixed(1)}s`);
  let word = 'is thinking…';
  const timer = setInterval(() => status(word), 100);
  status(word);
  try {
    const res = await fetch('/api/explain', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...m, guess }) });
    if (!res.ok) throw new Error(`server answered ${res.status}`);
    const lines = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let pending = '', raw = '', done = null;
    // Move lines appear as hoverable chips once their closing tag has arrived; illegal ones stay plain text.
    const showReply = text => reply.replaceChildren(...parseTagged(text, starts).map(p => {
      if (p.invalid) console.warn(`Claude wrote a line that isn't legal here: ${p.text}`);
      return p.steps ? lineChip(p.fen, p.text) : p.text;
    }));
    for (let chunk; !(chunk = await lines.read()).done;) {
      const parts = (pending + chunk.value).split('\n');
      pending = parts.pop();
      for (const msg of parts.map(l => JSON.parse(l))) {
        if (msg.sent) request.textContent = `Model: ${msg.sent.model}\n\nSystem prompt:\n${msg.sent.system}\n\nMessage:\n${msg.sent.prompt}`;
        if (msg.text) { word = 'is writing…'; raw += msg.text; showReply(raw); }
        if (msg.error) throw new Error(msg.error);
        if (msg.done) done = msg.done;
      }
    }
    if (!done) throw new Error('the reply ended early');
    word = 'answered';
    const { text, theme } = done;
    showReply(`${theme ? `Theme: ${theme}\n\n` : ''}${text}`);
    if (theme && m.id) { await api('/api/mistakes/update', { id: m.id, theme }); loadMistakes(); }
  } catch (e) {
    word = 'failed';
    reply.className = 'error';
    reply.textContent = `Claude couldn't answer: ${e.message}`;
  } finally {
    clearInterval(timer);
    status(word);
  }
}

async function grade(card, correct, message) {
  const next = schedule(card, correct);
  const days = INTERVAL_DAYS[next.box - 1];
  coachSay(`${message}\n${correct ? `Next review in ${days} day${days > 1 ? 's' : ''}.` : 'This one will come back soon.'}`);
  await api('/api/mistakes/update', { id: card.id, ...next }).catch(() => {});
  loadMistakes();
}

function startDrill(card) {
  if (card.type === 'course') return startExercise({ ex: { ...card, type: card.type_ ?? 'line' }, card, title: card.lessonTitle });
  drill = card;
  newGame({ fen: card.fen });
  coachSay(card.type === 'book'
    ? `${card.opening}: what's the book move here?\nThe idea: ${card.idea}`
    : `You played ${card.played} here, ${article(card.verdict)} ${card.verdict}. Find a better move.`);
}

function newGame({ fen, side, line } = {}) {
  game++;
  resigned = false;
  exercise = null;
  coachActions([]);
  chess = new Chess(fen);
  color = fen ? chess.turn() : side;
  opening = line ?? null;
  book = opening?.moves ?? null;
  marks = [];
  // Only full games from the start count toward the rating, and only without help.
  rated = fen ? null : { level: $('level').options[opponentLevel()].text, drops: [], assisted: $('show-quality').checked || $('show-lines').checked };
  $('eval').textContent = '…';
  if (!fen) coachSay(opening ? `${opening.name}. ${opening.idea}` : 'Mistakes get marked in the scoresheet with ?!, ? or ??. Click one to go through it with Claude.');
  ground.set({ orientation: colorName(color) });
  $('evalbar').classList.toggle('flip', color === 'b');
  sync();
  afterPositionChange();
}

const radio = name => document.querySelector(`input[name="${name}"]:checked`).value;
function startGame() { drill = null; newGame({ side: radio('play-color') }); }

async function loadMistakes() {
  cards = await api('/api/mistakes');
  const due = dueCards(cards);
  $('review').disabled = !due.length;
  $('review').textContent = due.length ? `Review ${due.length} position${due.length > 1 ? 's' : ''}` : 'Nothing due. Go play.';
  $('due-count').textContent = due.length || '';
  const themes = themeSummary(cards);
  $('themes').textContent = themes ? `What keeps coming up: ${themes}` : '';
  const habits = habitSummary(cards);
  $('habit-stats').textContent = habits.length ? `Habits you broke: ${habits.map(([h, n]) => `${h} ×${n}`).join(', ')}.` : '';
  $('mistakes').replaceChildren(...cards.toReversed().map(m => {
    const li = document.createElement('li');
    const b = document.createElement('button');
    b.className = 'card';
    const what = m.type === 'book' ? `${m.played}, left the book` : m.type === 'course' ? m.lessonTitle : `${m.played}${GLYPH[m.verdict]}`;
    const isDue = new Date(m.due) <= new Date();
    b.innerHTML = '<span class="what"></span><span class="where"></span><span class="when"></span>';
    b.querySelector('.what').textContent = what;
    b.querySelector('.what').classList.add(m.verdict ?? 'book');
    b.querySelector('.where').textContent = [m.opening ?? m.courseTitle, m.theme, ...habitsOf(m)].filter(Boolean).join(', ');
    b.querySelector('.when').textContent = isDue ? 'due' : new Date(m.due).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    b.onclick = () => startDrill(m);
    li.append(b);
    return li;
  }));
}

// Courses: lessons with exercises; a line exercise follows a fixed solution, a playout is played against Stockfish.
function coachActions(actions) {
  $('coach-actions').replaceChildren(...actions.map(([label, onClick, primary]) => {
    const b = document.createElement('button');
    b.textContent = label;
    b.className = primary ? 'primary' : 'secondary';
    b.onclick = onClick;
    return b;
  }));
}

const exerciseKey = (ci, li, ei) => `${courses[ci].id}/${li}/${ei}`;

function renderCourse() {
  const ci = Number($('course').value);
  const course = courses[ci];
  if (!course) return;
  $('course-summary').textContent = course.summary;
  $('lessons').replaceChildren(...course.lessons.map((lesson, li) => {
    const solved = lesson.exercises.filter((_, ei) => progress[exerciseKey(ci, li, ei)] === 'solved').length;
    const li_ = document.createElement('li');
    const b = document.createElement('button');
    b.className = 'card';
    b.innerHTML = '<span class="what"></span><span class="where"></span><span class="when"></span>';
    b.querySelector('.what').textContent = lesson.title;
    b.querySelector('.when').textContent = `${solved}/${lesson.exercises.length}`;
    b.onclick = () => openLesson(ci, li);
    li_.append(b);
    return li_;
  }));
  $('course-sources').replaceChildren(...(course.sources ?? []).map(s => {
    const a = document.createElement('a');
    a.href = s.url;
    a.target = '_blank';
    a.rel = 'noopener';
    a.textContent = s.title;
    return a;
  }));
}

function openLesson(ci, li) {
  const lesson = courses[ci].lessons[li];
  coachSay(`${lesson.title}\n\n${lesson.text}`);
  const first = lesson.exercises.findIndex((_, ei) => progress[exerciseKey(ci, li, ei)] !== 'solved');
  coachActions([[first === -1 ? 'Practise again' : 'Start exercises', () => startExercise({ ci, li, ei: Math.max(first, 0) }), true]]);
}

function startExercise({ ci, li, ei, ex, card, title }) {
  ex ??= courses[ci].lessons[li].exercises[ei];
  title ??= courses[ci].lessons[li].title;
  drill = null;
  newGame({ fen: ex.fen });
  exercise = { ci, li, ei, ex, card, title, step: 0, missed: false, moves: 0 };
  const count = ci == null ? '' : `, exercise ${ei + 1} of ${courses[ci].lessons[li].exercises.length}`;
  setStatus(`${title}${count}`);
  coachSay(ex.prompt);
  coachActions([]);
  updateTools();
}

function exerciseMove(move) {
  const { ex } = exercise;
  if (ex.type === 'playout') {
    exercise.moves++;
    afterPositionChange();
    return checkPlayout();
  }
  const uci = move.from + move.to;
  const ok = [ex.solution[exercise.step], ...(ex.accept?.[exercise.step] ?? [])].some(m => m.slice(0, 4) === uci);
  if (!ok) {
    chess.undo();
    sync();
    exercise.missed = true;
    coachSay(`${move.san} isn't it. ${ex.prompt}`);
    coachActions([['Show the solution', showSolution]]);
    return;
  }
  exercise.step++;
  if (exercise.step >= ex.solution.length) return finishExercise(true);
  coachSay('Good. Keep going.');
  afterPositionChange();
}

function showSolution() {
  exercise.missed = true;
  const { ex } = exercise;
  const moves = pvToSan(chess.fen(), ex.solution.slice(exercise.step), 20);
  coachSay(`Solution from here: ${moves}\n\n${ex.explanation ?? ''}`);
  const uci = ex.solution[exercise.step];
  ground.setAutoShapes([{ orig: uci.slice(0, 2), dest: uci.slice(2, 4), brush: 'green' }]);
  coachActions(nextActions());
}

// Playouts end on mate, a draw, or the move limit; the engine judges the position at the limit.
async function checkPlayout() {
  const { ex } = exercise;
  if (chess.isCheckmate()) return finishExercise(ex.goal === 'mate' && chess.turn() !== color);
  if (chess.isDraw()) return finishExercise(ex.goal === 'draw');
  if (exercise.moves >= (ex.maxMoves ?? 30) && chess.turn() === color) {
    if (ex.goal === 'mate') return finishExercise(false, `Out of moves: mate within ${ex.maxMoves}.`);
    const { score } = await beforeEval;
    const held = (color === 'w' ? 1 : -1) * (score.mate != null ? Math.sign(score.mate) * 10000 : score.cp) > -200;
    return finishExercise(held);
  }
  if (chess.turn() === color) setStatus(`${exercise.title}: move ${exercise.moves + 1} of ${ex.maxMoves ?? 30}`);
}

function nextActions() {
  const { ci, li, ei } = exercise;
  if (ci == null) return [];
  const total = courses[ci].lessons[li].exercises.length;
  return ei + 1 < total
    ? [['Next exercise', () => startExercise({ ci, li, ei: ei + 1 }), true], ['Retry', () => startExercise({ ci, li, ei })]]
    : [['Back to the lesson', () => openLesson(ci, li), true], ['Retry', () => startExercise({ ci, li, ei })]];
}

function finishExercise(success, note = '') {
  const { ci, li, ei, ex, card, missed } = exercise;
  const clean = success && !missed;
  game++; // stop any engine reply still on its way
  ground.set({ movable: { color: undefined } });
  coachSay(`${success ? (clean ? 'Solved.' : 'Solved, with help.') : `Not this time. ${note}`}\n\n${ex.explanation ?? ''}`);
  setStatus(success ? 'Exercise complete.' : 'Exercise failed.');
  coachActions(nextActions());
  if (card) return grade(card, clean, `${clean ? 'Solved.' : 'Missed it.'} ${ex.explanation ?? ''}`);
  const key = exerciseKey(ci, li, ei);
  progress[key] = clean ? 'solved' : 'missed';
  api('/api/profile', { courseProgress: { [key]: progress[key] } }).catch(() => {});
  renderCourse();
  // Missed exercises join the spaced-repetition review.
  if (!clean) saveMistake({ type: 'course', fen: ex.fen, prompt: ex.prompt, solution: ex.solution, accept: ex.accept, explanation: ex.explanation,
    type_: ex.type, goal: ex.goal, maxMoves: ex.maxMoves, lessonTitle: courses[ci].lessons[li].title, courseTitle: courses[ci].title });
}

// Study plan: actions picked from saved mistakes and course progress, plus Claude's note on why.
const sideName = c => (c === 'b' ? 'Black' : 'White');
const PLAN_ACTIONS = {
  review: a => [`Review ${a.count} position${a.count > 1 ? 's' : ''} you got wrong before`, 'Review now', () => startDrill(dueCards(cards)[0])],
  lesson: a => [`${courses.find(c => c.id === a.course).title}: "${a.title}", for ${a.weakness.toLowerCase()}`, `Open "${a.title}"`, () => {
    const ci = courses.findIndex(c => c.id === a.course);
    $('tab-courses').click();
    $('course').value = ci;
    renderCourse();
    openLesson(ci, a.lesson);
  }],
  opening: a => [`Practise the ${a.opening} as ${sideName(a.color)}, where your opening mistakes come from`, 'Practise opening', () => {
    drill = null;
    newGame({ side: a.color ?? 'w', line: OPENINGS.find(o => o.name === a.opening) });
  }],
  play: () => ['Play a game. Your mistakes will shape the next plan', 'New game', startGame],
};

// One weakness: Stockfish's diagnosis, the trend in Aryan's own games, and what worked for others, with sources.
function researchBlock({ weakness, findings, drill, failed }, weaknesses) {
  const w = weaknesses.find(x => x.name === weakness);
  const { recent, before } = w?.per100Moves ?? {};
  const rate = recent == null ? '' : ` Now ${recent} per 100 moves${before == null ? '' : `, was ${before}`}.`;
  const div = document.createElement('div');
  div.className = 'research';
  const h = document.createElement('h3');
  h.textContent = `${weakness}${rate}`;
  // Each finding shows the quote the app found on the linked page, so it can be checked.
  const list = document.createElement('ul');
  list.replaceChildren(...findings.map(({ claim, title, url, quote }) => {
    const li = document.createElement('li');
    const q = Object.assign(document.createElement('q'), { textContent: quote });
    const a = Object.assign(document.createElement('a'), { href: url, target: '_blank', rel: 'noopener', textContent: title });
    li.append(claim.replace(/\.?$/, ". "), q, " ", a);
    return li;
  }));
  const p = document.createElement('p');
  p.textContent = failed ?? `Drill: ${drill}`;
  div.append(h, list, p);
  return div;
}

async function showPlan() {
  const plan = await api('/api/plan').catch(() => null);
  if (!plan) return;
  const items = plan.actions.map(a => PLAN_ACTIONS[a.kind](a));
  const token = {};
  const render = (research, waiting) => {
    coachSay(`Today's plan\n\n${items.map(([text], i) => `${i + 1}. ${text}`).join('\n')}${waiting ? `\n\n${waiting}` : ''}`);
    $('coach').append(...research.map(r => researchBlock(r, plan.weaknesses)));
    coachActions(items.map(([, label, onClick], i) => [label, onClick, i === 0]));
    planToken = token;
  };
  if (!plan.researching.length) return render(plan.research);
  render(plan.research, `Claude is searching the web for what worked for players who struggle with ${plan.researching.join(' and ').toLowerCase()}. This can take a few minutes.`);
  const { research, error } = await api('/api/plan/research', {}).catch(e => ({ research: plan.research, error: e.message }));
  if (planToken === token) render(research, error && `Research didn't run: ${error}`); // only if the player hasn't moved on
}

// Tabs
const tabs = ['play', 'openings', 'courses', 'review'];
for (const t of tabs) $(`tab-${t}`).onclick = () => {
  for (const u of tabs) {
    $(`tab-${u}`).setAttribute('aria-selected', String(u === t));
    $(`panel-${u}`).hidden = u !== t;
  }
};

// Openings, grouped by White's first move
let selectedOpening = 0;
const groups = Object.groupBy(OPENINGS.map((o, i) => ({ ...o, i })), o => o.moves[0]);
for (const [first, list] of Object.entries(groups)) {
  const group = document.createElement('div');
  group.className = 'opening-group';
  const h = document.createElement('h3');
  h.textContent = `1.${first}`;
  group.append(h, ...list.map(o => {
    const label = document.createElement('label');
    label.innerHTML = `<input type="radio" name="opening" value="${o.i}"${o.i === 0 ? ' checked' : ''}> <span></span>`;
    label.querySelector('span').textContent = o.name;
    label.querySelector('input').onchange = () => { selectedOpening = o.i; $('opening-idea').textContent = o.idea; };
    return label;
  }));
  $('opening-list').append(group);
}
$('opening-idea').textContent = OPENINGS[0].idea;
$('start-opening').onclick = () => { drill = null; newGame({ side: radio('opening-color'), line: OPENINGS[selectedOpening] }); };

$('new-game').onclick = startGame;
// Progress used to live in this browser's storage: move it to the profile on disk once.
const local = { courseProgress: JSON.parse(localStorage.getItem('courseProgress') ?? '{}'), adaptiveLevel: Number(localStorage.getItem('adaptiveLevel') ?? NaN) };
if (Object.keys(local.courseProgress).length || Number.isInteger(local.adaptiveLevel)) {
  if (!Number.isInteger(local.adaptiveLevel)) delete local.adaptiveLevel;
  await api('/api/profile', local);
  localStorage.removeItem('courseProgress');
  localStorage.removeItem('adaptiveLevel');
}
const profile = await api('/api/profile');
progress = profile.courseProgress ?? {};
adaptiveLevel = profile.adaptiveLevel ?? adaptiveLevel;
courses = await api('/api/courses');
$('course').append(...courses.map((c, i) => new Option(c.title, i)));
$('course').onchange = renderCourse;
renderCourse();
$('hint').onclick = giveHint;
$('takeback').onclick = takeBack;
$('play-on').onclick = playOn;
$('resign').onclick = resign;

// Engine log: polls the server's record of searches while the panel is open.
let lastLogId = 0;
const fmt = n => (n >= 1e6 ? `${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n ?? '?'));
let polling = false;
async function pollEngineLog() {
  if (!$('engine-log').open || polling) return; // one poll at a time, so slow replies never pile up requests
  polling = true;
  const { entries = [], running = [] } = await api('/api/engine-log', { after: lastLogId }).catch(() => ({})).finally(() => (polling = false));
  $('log-running').textContent = running.map(r => `${r.engine} searching: ${r.go} (${r.seconds.toFixed(1)} s so far)`).join('\n');
  for (const e of entries) {
    lastLogId = e.id;
    const li = document.createElement('li');
    const head = document.createElement('div');
    head.className = 'log-head';
    head.textContent = `${new Date(e.at).toLocaleTimeString()} ${e.engine}: ${e.go}${e.multipv > 1 ? `, ${e.multipv} lines` : ''}`;
    const stats = document.createElement('div');
    stats.textContent = `depth ${e.depth ?? '?'}/${e.seldepth ?? '?'} · ${fmt(e.nodes)} positions · ${fmt(e.nps)}/s · ${((e.time ?? 0) / 1000).toFixed(2)} s · hash ${((e.hashfull ?? 0) / 10).toFixed(1)}% full`;
    const lines = document.createElement('ol');
    lines.replaceChildren(...e.lines.map(l => Object.assign(document.createElement('li'), { textContent: `${formatScore(l.score)} ${pvToSan(e.fen, l.pv ?? [l.move], 10)}` })));
    li.append(head, stats, lines);
    $('log-entries').prepend(li);
  }
  while ($('log-entries').children.length > 50) $('log-entries').lastChild.remove();
}
setInterval(pollEngineLog, 1000);
$('engine-log').ontoggle = pollEngineLog;

// Rating estimate from finished games against the Elo levels.
function recordGame() {
  if (!rated) return;
  const result = resigned ? 0 : chess.isCheckmate() ? (chess.turn() !== color ? 1 : 0) : 0.5;
  api('/api/games', { ...rated, result, color }).then(loadRating, () => {});
  rated = null;
}

async function loadRating() {
  const r = await api('/api/rating').catch(() => null);
  if (!r) return;
  $('rating-text').textContent = r.games
    ? `About ${r.rating}, and 90% likely between ${r.low} and ${r.high}, from ${r.games} rated game${r.games > 1 ? 's' : ''}.`
      + (r.recentAccuracy == null ? '' : ` Accuracy over your last games: ${r.recentAccuracy}%.`)
    : `No rated games yet, so this is just your stated rating: about ${r.rating}, somewhere between ${r.low} and ${r.high}. A game counts when you finish it from the start position against an Elo level, without hints, take backs, square colours or engine lines.`;
  const points = r.history;
  $('rating-chart').toggleAttribute('hidden', points.length < 2); // SVG elements have no .hidden property
  if (points.length < 2) return;
  const lo = Math.min(...points.map(p => p.low)), hi = Math.max(...points.map(p => p.high));
  const x = i => (i / (points.length - 1)) * 300, y = v => 76 - ((v - lo) / (hi - lo || 1)) * 72;
  const band = [...points.map((p, i) => `${x(i)},${y(p.high)}`), ...points.map((p, i) => `${x(i)},${y(p.low)}`).reverse()].join(' ');
  $('rating-chart').innerHTML = `<polygon class="band" points="${band}"/><polyline class="line" points="${points.map((p, i) => `${x(i)},${y(p.rating)}`).join(' ')}"/>`;
}

// Engine settings, saved in the profile on disk; the server checks the ranges too.
const { settings: engineSettings, limits } = await api('/api/engine');
for (const [name, [, min, max]] of Object.entries(limits)) Object.assign($('engine-form').elements[name], { min, max, step: 1, value: engineSettings[name] });
$('engine-form').onsubmit = async e => {
  e.preventDefault();
  const values = Object.fromEntries(Object.keys(limits).map(name => [name, Number($('engine-form').elements[name].value)]));
  $('engine-result').textContent = await api('/api/engine', values).then(() => 'Saved. Applies from the next move.', err => err.message);
};
$('show-quality').checked = localStorage.getItem('showQuality') === '1';
$('show-quality').onchange = () => {
  if (rated && $('show-quality').checked) rated.assisted = true;
  localStorage.setItem('showQuality', $('show-quality').checked ? '1' : '0');
  quality = $('show-quality').checked && helpAllowed() ? loadQuality(chess.fen(), color) : null;
};
$('review').onclick = () => startDrill(dueCards(cards)[0]);
$('show-checklist').checked = localStorage.getItem('showChecklist') !== '0';
$('show-checklist').onchange = () => { localStorage.setItem('showChecklist', $('show-checklist').checked ? '1' : '0'); showChecklist(); };
$('show-lines').checked = localStorage.getItem('showLines') === '1';
$('show-lines').onchange = () => {
  if (rated && $('show-lines').checked) rated.assisted = true; localStorage.setItem('showLines', $('show-lines').checked ? '1' : '0'); showLines(); };
$('show-plan').onclick = showPlan;

// Claude connection
async function checkClaude(promise = api('/api/claude')) {
  const pill = $('claude-pill');
  pill.dataset.state = 'checking';
  pill.textContent = 'Checking Claude…';
  const { connected, error } = await promise.catch(e => ({ connected: false, error: e.message }));
  pill.dataset.state = connected ? 'on' : 'off';
  pill.textContent = connected ? 'Claude connected' : 'Connect Claude';
  return { connected, error };
}
$('claude-pill').onclick = () => $('claude-dialog').showModal();
$('copy-cmd').onclick = async () => {
  await navigator.clipboard.writeText('claude setup-token');
  $('copy-cmd').textContent = 'Copied';
};
$('token-form').onsubmit = async e => {
  e.preventDefault();
  $('token-result').textContent = 'Connecting…';
  const { connected, error } = await checkClaude(api('/api/claude/token', { token: $('token').value }));
  $('token').value = '';
  $('token-result').textContent = connected ? 'Connected. The token is saved in .env, so it survives restarts.' : `Not connected: ${error}`;
  if (connected) setTimeout(() => $('claude-dialog').close(), 1200);
};

$('level').append(...(await api('/api/levels')).map((name, i) => new Option(name, i)));
$('level').append(new Option('', ADAPTIVE));
$('level').value = ADAPTIVE;
labelAdaptive();
await loadMistakes();
loadRating();
startGame();
showPlan();
checkClaude();
