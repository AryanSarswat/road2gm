import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Chess, validateFen } from 'chess.js';
import { Engine, analysisCache } from './src/engine.js';
import { explain, explainRequest, testConnection, researchWeakness, pageSays } from './src/coach.js';
import { analyse, examplesOf } from './src/plan.js';
import { estimate, history, gameAccuracy, PRIOR } from './src/rating.js';
import { ENGINE_SETTINGS, withDefaults, mergeEngineSettings, updateProfile } from './src/settings.js';
import { randomUUID } from 'node:crypto';
import { habitsOf } from './src/habits.js';
import { pvToSan } from './src/moves.js';
import { formatScore } from './src/judge.js';

const ROOT = import.meta.dirname;
const PORT = Number(process.env.PORT) || 3000;
const MISTAKES = path.join(ROOT, 'data', 'mistakes.json');
const PROFILE = path.join(ROOT, 'data', 'profile.json');   // course progress, adaptive level, moves played per day
const RESEARCH = path.join(ROOT, 'data', 'research.json'); // web research per weakness, with checked sources
const GAMES = path.join(ROOT, 'data', 'games.json');       // finished games from the start position, for the rating estimate
const ENV_FILE = path.join(ROOT, '.env');

// Opponent strength. Stockfish's UCI_Elo bottoms out at 1320, so the lowest levels use Skill Level.
const LEVELS = [
  { name: 'Level 1 (beginner)', options: { UCI_LimitStrength: false, 'Skill Level': 0 } },
  { name: 'Level 2 (casual)', options: { UCI_LimitStrength: false, 'Skill Level': 3 } },
  ...[1400, 1600, 1800, 2000, 2400].map(elo => ({ name: `Elo ${elo}`, options: { UCI_LimitStrength: true, UCI_Elo: elo } })),
  { name: 'Full strength', options: { UCI_LimitStrength: false, 'Skill Level': 20 } },
];

async function engineSettings() {
  return withDefaults((await readJson(PROFILE, {})).engine);
}

// The last searches of both engines, for the engine log panel.
const engineLog = [];
let logId = 0;
const logSearch = entry => {
  engineLog.push({ id: ++logId, at: new Date().toISOString(), ...entry });
  if (engineLog.length > 100) engineLog.shift();
};
const opponent = new Engine('Opponent', logSearch);
// A depth-limited search can run for a minute in a sharp position, holding up every analysis queued behind it.
const ANALYSIS_CAP_MS = 4000;
const analysisGo = depth => `go depth ${depth} movetime ${ANALYSIS_CAP_MS}`;
// Display-only searches (engine lines, move colours) are skipped if a newer one of the same kind is already waiting.
const newest = {};
const latest = (kind, fen) => {
  const token = (newest[kind] = Symbol(fen));
  return () => newest[kind] !== token;
};
const analyst = new Engine('Analyst', logSearch); // full strength, used only to judge moves

// Judging a move needs the position after it. While the player thinks, the positions after the engine's top
// three moves are analysed ahead (see /api/prefetch), so judging is instant when they play one of them.
const analysisOf = analysisCache((fen, depth, opts, isStale) => analyst.search(fen, analysisGo(depth), { MultiPV: 1, ...opts }, isStale));

// URL prefix -> folder served as static files.
const STATIC = {
  '/vendor/chessground/': 'node_modules/chessground/',
  '/vendor/chess.js/': 'node_modules/chess.js/dist/esm/',
  '/src/': 'src/',
  '/': 'public/',
};
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json' };

async function readJson(file, fallback) {
  try { return JSON.parse(await fs.readFile(file, 'utf8')); } catch { return fallback; }
}
const readMistakes = () => readJson(MISTAKES, []);

function checkFen(fen) {
  if (!validateFen(fen).ok) throw new Error('Invalid FEN'); // a bad FEN can make Stockfish hang
  return fen;
}

let saving = Promise.resolve(); // serialize writes so overlapping saves don't drop entries
function updateJson(file, fallback, change) {
  return (saving = saving.catch(() => {}).then(async () => {
    const data = await readJson(file, fallback);
    const result = change(data);
    await fs.mkdir(path.dirname(file), { recursive: true });
    await fs.writeFile(file, JSON.stringify(data, null, 2));
    return result;
  }));
}
const updateMistakes = change => updateJson(MISTAKES, [], change);

async function loadCourses() {
  const dir = path.join(ROOT, 'src', 'courses');
  const files = (await fs.readdir(dir)).filter(f => f.endsWith('.json')).sort();
  return Promise.all(files.map(async f => JSON.parse(await fs.readFile(path.join(dir, f), 'utf8'))));
}

// The study plan: actions come from the saved data on every request (cheap). Claude researches the top
// weaknesses on the web (slow), so that is cached per weakness and redone every two weeks.
const MIN_MISTAKES_FOR_RESEARCH = 3;
const RESEARCH_TOP = 2;
const RESEARCH_MAX_AGE = 14 * 24 * 60 * 60 * 1000;
async function currentPlan() {
  const [cards, profile, courses, research] = await Promise.all([readMistakes(), readJson(PROFILE, {}), loadCourses(), readJson(RESEARCH, {})]);
  const analysis = analyse({ cards, progress: profile.courseProgress, activity: profile.activity, courses });
  const targets = analysis.weaknesses.slice(0, RESEARCH_TOP).map(w => w.name);
  const fresh = name => research[name] && Date.now() - new Date(research[name].date) < RESEARCH_MAX_AGE;
  const missing = analysis.games >= MIN_MISTAKES_FOR_RESEARCH ? targets.filter(t => !fresh(t)) : [];
  return { cards, analysis, research: targets.filter(fresh).map(weakness => ({ weakness, ...research[weakness] })), missing };
}

// Keeps only findings whose quote is really on the page: Claude can misremember or overstate a source.
async function checkFindings(findings) {
  const pages = {};
  const fetchPage = async url => {
    const { protocol, hostname } = new URL(url);
    if (protocol !== 'https:' || !/[a-z]\.[a-z]+$/i.test(hostname)) return ''; // public hosts only
    try {
      const res = await fetch(url, { redirect: 'follow', signal: AbortSignal.timeout(15_000) });
      return res.ok ? await res.text() : '';
    } catch { return ''; }
  };
  const checked = await Promise.all(findings.map(async f => pageSays(await (pages[f.url] ??= fetchPage(f.url)), f.quote)));
  return findings.filter((_, i) => checked[i]);
}

let refreshing = null;
function refreshResearch() {
  return (refreshing ??= (async () => {
    const { cards, missing } = await currentPlan();
    for (const weakness of missing) {
      const found = await researchWeakness(weakness, examplesOf(cards, weakness));
      const findings = await checkFindings(found.findings);
      const date = new Date().toISOString();
      const entry = findings.length ? { findings, drill: found.drill, date }
        : { findings: [], failed: `None of the ${found.findings.length} findings Claude returned could be matched to their source pages.`, date };
      await updateJson(RESEARCH, {}, all => { all[weakness] = entry; });
    }
    return (await currentPlan()).research;
  })().finally(() => (refreshing = null)));
}

let claudeCheck = null; // cached: each check is a real (tiny) Claude request

const routes = {
  'GET /api/levels': () => LEVELS.map(l => l.name),
  'GET /api/courses': loadCourses,
  'GET /api/profile': () => readJson(PROFILE, {}),
  // Merges { courseProgress: { "course/lesson/exercise": "solved" | "missed" }, adaptiveLevel }.
  'POST /api/profile': update => updateJson(PROFILE, {}, profile => updateProfile(profile, update, LEVELS.length)),
  'GET /api/plan': async () => {
    const { analysis, research, missing } = await currentPlan();
    return { ...analysis, research, researching: missing };
  },
  'POST /api/plan/research': async () => ({ research: await refreshResearch() }),
  'POST /api/move': async ({ fen, level }) => {
    const l = LEVELS[level] ?? LEVELS[2];
    const { opponentMs, Threads, Hash } = await engineSettings();
    const ms = l.name === 'Full strength' ? Math.max(1000, opponentMs) : opponentMs;
    return opponent.search(checkFen(fen), `go movetime ${ms}`, { ...l.options, Threads, Hash });
  },
  'POST /api/analyze': async ({ fen }) => {
    const { analysisDepth, Threads, Hash } = await engineSettings();
    fen = checkFen(fen);
    if (!analysisOf.has(fen, analysisDepth)) { // the player went another way: drop what was prepared
      latest('prefetch');
      analyst.stopIfStale();
    }
    return analysisOf(fen, analysisDepth, { Threads, Hash });
  },
  // Analyses the positions after the engine's top three moves, while the player is still thinking.
  'POST /api/prefetch': async ({ fen }) => {
    const { analysisDepth, Threads, Hash } = await engineSettings();
    fen = checkFen(fen);
    const isStale = latest('prefetch', fen);
    const top = await analyst.search(fen, 'go depth 10', { MultiPV: 3, Threads, Hash }, isStale);
    const after = (top?.lines ?? []).map(l => {
      const c = new Chess(fen);
      c.move({ from: l.move.slice(0, 2), to: l.move.slice(2, 4), promotion: l.move[4] });
      return c.fen();
    });
    await Promise.all(after.map(f => analysisOf(f, analysisDepth, { Threads, Hash }, isStale)));
    return { prepared: after.length };
  },
  // Stockfish's top lines, for the engine-lines panel.
  'POST /api/lines': async ({ fen }) => {
    const { analysisDepth, lines, Threads, Hash } = await engineSettings();
    const result = await analyst.search(checkFen(fen), analysisGo(analysisDepth), { MultiPV: lines, Threads, Hash }, latest('lines', fen));
    return result?.lines ?? [];
  },
  // Every legal move with its score, for colouring the squares a selected piece can go to. Kept shallow so it stays quick.
  'POST /api/move-quality': async ({ fen }) => {
    const { Threads, Hash } = await engineSettings();
    const result = await analyst.search(checkFen(fen), 'go depth 10', { MultiPV: 256, Threads, Hash }, latest('quality', fen));
    return result?.lines ?? [];
  },
  'POST /api/engine-log': ({ after = 0 }) => ({
    entries: engineLog.filter(e => e.id > after),
    running: [opponent, analyst].filter(e => e.running).map(e => ({ engine: e.name, ...e.running, seconds: (Date.now() - e.running.since) / 1000 })),
  }),
  'GET /api/engine': async () => ({ settings: await engineSettings(), limits: ENGINE_SETTINGS }),
  'POST /api/engine': update => updateJson(PROFILE, {}, profile => (profile.engine = mergeEngineSettings(profile.engine, update))),
  'GET /api/claude': () => (claudeCheck ??= testConnection()),
  // Saves a `claude setup-token` token to .env (read by `npm start`) and uses it right away.
  'POST /api/claude/token': async ({ token }) => {
    token = String(token ?? '').trim();
    if (!/^[\w-]{20,}$/.test(token)) throw new Error("That doesn't look like a token from claude setup-token.");
    const previous = process.env.CLAUDE_CODE_OAUTH_TOKEN;
    process.env.CLAUDE_CODE_OAUTH_TOKEN = token;
    const result = await (claudeCheck = testConnection());
    if (!result.connected) { // keep the old token rather than saving one that doesn't work
      if (previous === undefined) delete process.env.CLAUDE_CODE_OAUTH_TOKEN; else process.env.CLAUDE_CODE_OAUTH_TOKEN = previous;
      claudeCheck = null;
      return result;
    }
    await fs.writeFile(ENV_FILE, `CLAUDE_CODE_OAUTH_TOKEN=${token}\n`, { mode: 0o600 });
    await fs.chmod(ENV_FILE, 0o600);
    return result;
  },
  'GET /api/mistakes': readMistakes,
  // drops: how much win% each of the player's moves gave away.
  'POST /api/games': ({ level, result, color, drops, assisted }) => {
    if (!LEVELS.some(l => l.name === level) || ![0, 0.5, 1].includes(result) || !['w', 'b'].includes(color)
      || !Array.isArray(drops) || drops.length > 500 || !drops.every(Number.isFinite)) throw new Error('Bad game record');
    return updateJson(GAMES, [], all => {
      const g = { date: new Date().toISOString(), level, result, color, moves: drops.length, accuracy: gameAccuracy(drops), assisted: assisted === true };
      all.push(g);
      return g;
    });
  },
  'GET /api/rating': async () => {
    const games = await readJson(GAMES, []);
    const accuracies = games.map(g => g.accuracy).filter(a => a != null).slice(-10);
    return { ...estimate(games), history: history(games), played: games.length, prior: PRIOR,
      recentAccuracy: accuracies.length ? Math.round(accuracies.reduce((s, a) => s + a, 0) / accuracies.length) : null };
  },
  // New mistakes enter the review queue due immediately.
  'POST /api/mistakes': m => updateMistakes(all => {
    const card = { ...m, id: randomUUID(), date: new Date().toISOString(), box: 0, due: new Date().toISOString() };
    all.push(card);
    return card;
  }),
  'POST /api/mistakes/update': ({ id, ...fields }) => updateMistakes(all => {
    const card = all.find(c => c.id === id);
    if (!card) throw new Error('No such mistake');
    return Object.assign(card, fields);
  }),
};

async function serveStatic(url, res) {
  const prefix = Object.keys(STATIC).find(p => url.startsWith(p));
  const dir = path.join(ROOT, STATIC[prefix]);
  try {
    const file = path.join(dir, url === '/' ? 'index.html' : decodeURIComponent(url.slice(prefix.length)));
    if (!file.startsWith(dir)) return res.writeHead(403).end();
    const body = await fs.readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream' }).end(body);
  } catch {
    res.writeHead(404).end('Not found');
  }
}

// Streams the coach's explanation as JSON lines: what was sent, then reply text as it arrives, then done or error.
async function streamExplain(mistake, res) {
  res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
  const send = obj => res.write(JSON.stringify(obj) + '\n');
  try {
    const fen = checkFen(mistake.fen);
    const { analysisDepth, Threads, Hash } = await engineSettings();
    const { lines } = await analyst.search(fen, analysisGo(analysisDepth), { MultiPV: 3, Threads, Hash });
    const { rating, low, high } = estimate(await readJson(GAMES, []));
    const request = explainRequest(mistake, {
      lines: lines.map(l => ({ eval: formatScore(l.score), san: pvToSan(fen, l.pv) })),
      habits: habitsOf(mistake),
      rating: `${rating} (90% range ${low}-${high})`,
    });
    send({ sent: request });
    send({ done: await explain(request, text => send({ text })) });
  } catch (e) { send({ error: e.message }); }
  res.end();
}

const streams = { 'POST /api/explain': streamExplain }; // routes that write their own response

http.createServer(async (req, res) => {
  // Blocks DNS-rebinding pages, which would otherwise count as same-origin.
  if (![`localhost:${PORT}`, `127.0.0.1:${PORT}`].includes(req.headers.host)) return res.writeHead(403).end();
  const url = req.url.split('?')[0];
  const key = `${req.method} ${url}`;
  const route = routes[key] ?? streams[key];
  if (!route) return serveStatic(url, res);
  // Only accept JSON so other websites can't drive the engine or Claude via simple cross-site POSTs.
  if (req.method === 'POST' && req.headers['content-type'] !== 'application/json') return res.writeHead(415).end();
  try {
    let body = '';
    for await (const chunk of req) body += chunk;
    if (streams[key]) return streams[key](JSON.parse(body), res);
    const result = await route(body ? JSON.parse(body) : {});
    res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result));
  } catch (e) {
    res.writeHead(500, { 'Content-Type': 'application/json' }).end(JSON.stringify({ error: e.message }));
  }
}).listen(PORT, '127.0.0.1', () => console.log(`road2gm running at http://localhost:${PORT}`));

// Research new weaknesses in the background at startup, so it is usually ready by the time the page opens.
refreshResearch().catch(e => console.error(`Study plan research not updated: ${e.message}`));
