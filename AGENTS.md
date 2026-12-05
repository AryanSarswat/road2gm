# AGENTS.md

Notes for coding agents working on road2gm. Read README.md first for what the app does.

## Layout

- `server.js`: plain `node:http` server on 127.0.0.1. JSON API routes (`routes` object, keyed `"METHOD /path"`) plus static files. No framework, no bundler.
- `src/engine.js`: one Stockfish process over UCI. Searches are queued; options are only re-sent when they change (re-sending `Hash` clears it). Scores are always from White's view.
- `src/judge.js`: win% curve and mistake thresholds (lichess). `src/review.js`: Leitner spaced repetition.
- `src/plan.js`: mistake classifier (from engine lines) and the daily plan. `src/habits.js`: habit tags and the board-only pre-move checklist (shared with the browser). `src/rating.js`: rating estimate and accuracy. `src/moves.js`: UCI to SAN and the `<moves from="before|after">` tags in Claude's replies (shared with the browser). `src/settings.js`: validation for profile and engine settings.
- `src/coach.js`: calls the Claude Code CLI (`claude -p`, tools off except WebSearch/WebFetch for research). Explanations stream (`--output-format stream-json`); `POST /api/explain` answers with JSON lines: `sent`, then `text` pieces, then `done` or `error`. `src/openings.js`: opening book.
- `src/courses/*.json`: course content, format in `src/courses/SCHEMA.md`. `scripts/verify-course.js` checks them with Stockfish.
- `public/`: `index.html`, `app.js` (all client logic, ES module), `style.css`. chessground and chess.js are served from `node_modules` via an import map.
- `data/`: the user's real data (git-ignored). Never wipe it.

## Commands

`make` lists everything (`make ci` = lint + test, `make release TAG=v1.2.3` tags a release). Underneath:

```bash
npm start                # needs `brew install stockfish`
npm test                 # node --test; engine tests spawn real Stockfish
npm run lint             # ESLint (flat config in eslint.config.js); must be clean
npm run verify-courses   # depth-22 Stockfish check of every exercise; run after editing a course
```

## Engines

Two Stockfish processes: `opponent` (strength-limited by level) and `analyst` (full strength; eval bar, mistake judging, engine lines, move colours). Defaults: opponent 300 ms/move (Full strength at least 1 s), analysis depth 16, 3 lines, 1 thread, 16 MB hash; move colours stay at depth 10 with MultiPV 256 so they are instant. Analysis is also capped at 4 s (`go depth N movetime 4000`): uncapped depth-20 searches took up to 50 s in sharp positions and queued everything behind them. Engine-line and move-colour searches that a newer request has superseded are skipped (`search(..., isStale)`). On the player's turn the client calls `/api/prefetch`, which analyses the positions after the top three moves into `analysisCache`; an `/api/analyze` for any other position stops that prefetch. User changes live in `data/profile.json` under `engine`, ranges in `src/settings.js`.

## Conventions

- Before committing: `npm run lint` and `npm test` must pass. CI runs both on push (`.github/workflows/ci.yml`, Stockfish from apt at `/usr/games/stockfish`).
- Commit messages: `<type>: <description>` (feat, fix, refactor, docs, test, chore, perf, ci). The GitHub repo is private; never commit `data/` or `.env`.
- Diagnoses shown to the user come from engine evidence (`classify`, `habitsOf`); Claude explains and researches, and research claims must carry a quote that is verified on the source page.
- Minimal, surgical changes; match the existing plain-JS style. No new dependencies without a reason.
- Every new piece of logic gets a test in `test/`. Pure logic lives in `src/` so it can be tested without the server.
- Validate everything the browser sends (FEN via `checkFen`, profile/settings via `src/settings.js`). POST must be `application/json`; the Host check blocks DNS rebinding.
- Course text must be original; credit sources; every exercise must pass `npm run verify-courses`.
- Don't brand anything after other products (no ChessUp/chess.com look or names).

## Gotchas

- **Warn the user before restarting the server.** Restarting while their page is open makes in-flight requests fail with "Load failed". Restart with `kill $(lsof -tiTCP:3000 -sTCP:LISTEN)` then `npm start`. Client-only changes (`public/`) need just a page refresh.
- When testing in a browser, back up `data/` first and remove any test mistakes, games or move counts afterwards.
- The Claude token lives only in `.env` (mode 600, git-ignored). Never read, print or commit it.
- `UCI_Elo` has a floor of 1320, so the lowest levels use `Skill Level` instead; those levels have no known Elo and don't count for the rating.
- SVG elements have no `.hidden` property; use `toggleAttribute('hidden', …)`.
- Course progress used to be in browser `localStorage`; the client migrates it to `data/profile.json` once.
