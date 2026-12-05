import { spawn } from 'node:child_process';
import os from 'node:os';

export const THEMES = ['Hanging piece', 'Missed tactic', 'Missed opponent threat', 'King safety', 'Opening principles',
  'Pawn structure', 'Piece activity', 'Calculation error', 'Endgame technique'];

const SYSTEM = `You are a friendly, concrete chess coach for one student who is working toward 2000 rapid.
You get Stockfish's analysis of one of the student's mistakes. Stockfish is right: explain its lines, never contradict them,
and never invent a variation that is not in them. Name squares and pieces, not vague ideas.
Every move sequence you write, even a single move, goes in a tag naming the position it starts from:
<moves from="before">Nf3 Nc6 d4</moves> starts in the position before the student's move;
<moves from="after">Kxf7 Qh5+</moves> starts right after the student's move. Use plain SAN, no move numbers.
First line exactly: "Theme: <one of ${THEMES.join(', ')}>".
Then 2-4 short paragraphs in plain text, no headings or markdown:
1. If the student gave their own guess, start with what they got right and what they missed.
2. The refutation: what the played move allowed or gave up, shown with the engine's reply line.
3. The idea behind the engine's best move, in human terms (threats, piece activity, king safety, pawn structure).
4. One lesson phrased as a check the student can run before moving; tie it to the habit tags when there are any.`;

// ctx: the engine's top lines in the position ({ eval, san }), habit tags from habitsOf, and the rating estimate.
export function buildPrompt(m, { lines = [], habits = [], rating } = {}) {
  const side = m.color === 'w' ? 'White' : 'Black';
  return [
    rating && `Student's estimated rating: about ${rating}.`,
    `Position before the move (FEN): ${m.fen}`,
    m.opening && `Opening: ${m.opening}`,
    `Student played ${side}: ${m.played} (${m.verdict}, win chance dropped ${m.drop}%).`,
    `Eval before: ${m.evalBefore}; eval after: ${m.evalAfter} (from White's view).`,
    `Engine best move: ${m.best}. Best line: <moves from="before">${m.bestLine}</moves>`,
    lines.length && `Stockfish's top lines before the move:\n${lines.map(l => `${l.eval}: <moves from="before">${l.san}</moves>`).join('\n')}`,
    `Engine's reply line after the student's move: <moves from="after">${m.refutation}</moves>`,
    habits.length && `Thinking habits this move broke (from the engine's moves): ${habits.join(', ')}.`,
    m.guess && `Student's own guess, written before seeing the engine: "${m.guess}"`,
    `Why was ${m.played} ${m.verdict === 'inaccuracy' ? 'an' : 'a'} ${m.verdict}?`,
  ].filter(Boolean).join('\n');
}

// Splits Claude's "Theme: ..." first line from the explanation.
export function parseReply(raw) {
  const m = raw.match(/^\s*Theme:\s*(.+)$/m);
  const theme = m && THEMES.find(t => m[1].toLowerCase().includes(t.toLowerCase()));
  return { theme: theme || null, text: (m ? raw.replace(m[0], '') : raw).trim() };
}

// One line of `claude -p --output-format stream-json`: a piece of reply text, or the final result.
export function streamEvent(line) {
  let e;
  try { e = JSON.parse(line); } catch { return null; }
  if (e.type === 'stream_event' && e.event?.delta?.type === 'text_delta') return { text: e.event.delta.text };
  if (e.type === 'result') return e.is_error ? { error: e.result || e.subtype || 'Claude returned an error' } : { result: e.result };
  return null;
}

// Runs the local Claude Code CLI, so it uses the user's own Claude subscription (no API key).
// With onText, the reply is streamed and onText gets each piece as it arrives.
function runClaude(args, input = '', timeout = 120_000, onText) {
  if (onText) args = [...args, '--output-format', 'stream-json', '--verbose', '--include-partial-messages'];
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE; // the CLI refuses to start "nested" if this leaks in from a Claude session
    // Run from the temp dir so no project CLAUDE.md or hooks leak into the coaching prompt.
    const proc = spawn(process.env.CLAUDE_PATH || 'claude', args, { cwd: os.tmpdir(), env, timeout });
    let out = '', err = '', pending = '', result = null, failed = null;
    proc.stdout.on('data', d => {
      if (!onText) return (out += d);
      const lines = (pending + d).split('\n');
      pending = lines.pop();
      for (const e of lines.map(streamEvent)) {
        if (e?.text) onText(e.text);
        if (e?.result !== undefined) result = e.result;
        if (e?.error) failed = e.error;
      }
    });
    proc.stderr.on('data', d => (err += d));
    proc.on('error', e => reject(new Error(`Could not run the claude CLI: ${e.message}`)));
    proc.on('close', code => {
      if (onText && !failed && result !== null) return resolve(result);
      if (!onText && code === 0) return resolve(out);
      const msg = ((failed || err || out).trim() || `claude exited ${code}`).replace(/([^.])$/, '$1.');
      const hint = /authenticat|oauth|log ?in/i.test(msg) ? ' Connect Claude from the button at the top of the page.' : '';
      reject(new Error(msg + hint));
    });
    proc.stdin.end(input);
  });
}

const PROMPT_ARGS = ['-p', '--tools', '', '--strict-mcp-config', '--setting-sources', 'project', '--no-session-persistence'];

// What explain sends, so the page can show it.
export const explainRequest = (mistake, ctx) => ({ model: process.env.CLAUDE_MODEL || 'sonnet', system: SYSTEM, prompt: buildPrompt(mistake, ctx) });

export async function explain({ model, system, prompt }, onText) {
  const out = await runClaude([...PROMPT_ARGS, '--model', model, '--system-prompt', system], prompt, 120_000, onText);
  return parseReply(out);
}

// A real round trip, since `claude auth status` reports a saved token as fine even when it is invalid.
export async function testConnection() {
  try {
    await runClaude([...PROMPT_ARGS, '--model', 'haiku'], 'Reply with the single word OK.');
    return { connected: true };
  } catch (e) {
    return { connected: false, error: e.message };
  }
}

const RESEARCH_SYSTEM = `You research chess improvement methods for a student rated about 1450 rapid who wants to reach 2000.
You are given one recurring weakness, diagnosed by Stockfish from the student's own games, with examples.
Use web search, then open the pages, to find what has actually worked for players with this same weakness: coaches'
published methods, documented improvement stories from club players, and research on chess skill where it exists.
Every finding must be something a page says, backed by a sentence copied word for word from that page; the app checks
each quote against the page and drops findings whose quote it can't find. Use freely readable web pages, not PDFs or
paywalled posts. Add no numbers, ratings or claims that are not on the page.
Reply in exactly this format, plain text, 2-5 FINDING lines:
FINDING: one sentence saying what worked | page title | https://url | "exact sentence copied from the page"
DRILL: one concrete daily drill for this student, based only on the findings.`;

export function parseResearch(raw) {
  const findings = [...raw.matchAll(/^FINDING:\s*(.+?)\s*\|\s*(.+?)\s*\|\s*(https:\/\/\S+)\s*\|\s*["“](.+)["”]\s*$/gm)]
    .map(([, claim, title, url, quote]) => ({ claim, title, url, quote }));
  return { findings, drill: raw.match(/^DRILL:\s*(.+)$/m)?.[1].trim() ?? '' };
}

// Word-for-word check that ignores markup, punctuation, case and spacing.
const words = text => text.replace(/<[^>]*>/g, ' ').replace(/&[#\w]+;/g, ' ').toLowerCase().match(/[\p{L}\p{N}]+/gu)?.join(' ') ?? '';
export const pageSays = (page, quote) => words(quote).length >= 20 && words(page).includes(words(quote));

export async function researchWeakness(weakness, examples) {
  const tools = 'WebSearch,WebFetch';
  const args = ['-p', '--tools', tools, '--allowedTools', tools, '--strict-mcp-config', '--setting-sources', 'project', '--no-session-persistence',
    '--model', process.env.CLAUDE_MODEL || 'sonnet', '--system-prompt', RESEARCH_SYSTEM];
  const out = await runClaude(args, `Weakness: ${weakness}\nThe student's recent examples:\n${examples.join('\n')}`, 600_000);
  return parseResearch(out);
}
