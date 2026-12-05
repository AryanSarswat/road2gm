import { spawn } from 'node:child_process';
import os from 'node:os';

export const THEMES = ['Hanging piece', 'Missed tactic', 'Missed opponent threat', 'King safety', 'Opening principles',
  'Pawn structure', 'Piece activity', 'Calculation error', 'Endgame technique'];

const SYSTEM = `You are a friendly, concrete chess coach. Your student is rated about 1450 rapid and is working toward 2000.
Explain using the engine facts you are given; never invent variations that contradict them.
First line exactly: "Theme: <one of ${THEMES.join(', ')}>".
Then 2-4 short paragraphs in plain text, no headings. Cover:
1. If the student gave their own guess, start with what they got right and what they missed.
2. What the played move allowed or missed, shown with the engine's line.
3. Why the engine's best move is better, in human terms (threats, piece activity, king safety, pawn structure).
4. One short lesson, phrased as a check the student can run before moving (for example: checks, captures and threats for both sides).`;

export function buildPrompt(m) {
  return `Position before the move (FEN): ${m.fen}
${m.opening ? `Opening: ${m.opening}\n` : ''}Student played ${m.color === 'w' ? 'White' : 'Black'}: ${m.played} (${m.verdict}, win chance dropped ${m.drop}%)
Eval before: ${m.evalBefore}; eval after: ${m.evalAfter} (White's view)
Engine best move: ${m.best}; best line: ${m.bestLine}
Engine's punishing reply line after the student's move: ${m.refutation}
${m.guess ? `Student's own guess, written before seeing the engine: "${m.guess}"\n` : ''}Why was ${m.played} ${m.verdict === 'inaccuracy' ? 'an' : 'a'} ${m.verdict}?`;
}

// Splits Claude's "Theme: ..." first line from the explanation.
export function parseReply(raw) {
  const m = raw.match(/^\s*Theme:\s*(.+)$/m);
  const theme = m && THEMES.find(t => m[1].toLowerCase().includes(t.toLowerCase()));
  return { theme: theme || null, text: (m ? raw.replace(m[0], '') : raw).trim() };
}

// Runs the local Claude Code CLI, so it uses the user's own Claude subscription (no API key).
function runClaude(args, input = '', timeout = 120_000) {
  return new Promise((resolve, reject) => {
    const env = { ...process.env };
    delete env.CLAUDECODE; // the CLI refuses to start "nested" if this leaks in from a Claude session
    // Run from the temp dir so no project CLAUDE.md or hooks leak into the coaching prompt.
    const proc = spawn(process.env.CLAUDE_PATH || 'claude', args, { cwd: os.tmpdir(), env, timeout });
    let out = '', err = '';
    proc.stdout.on('data', d => (out += d));
    proc.stderr.on('data', d => (err += d));
    proc.on('error', e => reject(new Error(`Could not run the claude CLI: ${e.message}`)));
    proc.on('close', code => {
      if (code === 0) return resolve(out);
      const msg = ((err || out).trim() || `claude exited ${code}`).replace(/([^.])$/, '$1.');
      const hint = /authenticat|oauth|log ?in/i.test(msg) ? ' Connect Claude from the button at the top of the page.' : '';
      reject(new Error(msg + hint));
    });
    proc.stdin.end(input);
  });
}

const PROMPT_ARGS = ['-p', '--tools', '', '--strict-mcp-config', '--setting-sources', 'project', '--no-session-persistence'];

export async function explain(mistake) {
  const out = await runClaude([...PROMPT_ARGS, '--model', process.env.CLAUDE_MODEL || 'sonnet', '--system-prompt', SYSTEM], buildPrompt(mistake));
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
