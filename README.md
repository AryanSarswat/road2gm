# road2gm

Local chess trainer for getting from about 1450 to 2000 rapid: play Stockfish at a chosen strength, drill major openings, work through structured courses, get your mistakes flagged and explained by Claude, and follow a daily plan built from your own mistakes.

## Run

```bash
make install          # once: Stockfish (Homebrew) and npm packages
make start            # then open http://localhost:3000
make                  # lists every command: dev, restart, test, lint, lint-fix, verify-courses, ci, release TAG=v1.0.0, clean
```

The npm scripts behind them still work (`npm start`, `npm test`, `npm run lint`, `npm run verify-courses`).

Claude features (mistake explanations, plan research) call the Claude Code CLI (`claude -p`) on this Mac, so they run on your Claude subscription, not an API key. Click "Connect Claude" at the top of the app: run `claude setup-token` once, paste the token, and the app tests it and saves it to `.env` (git-ignored, read by `npm start`).

Env overrides: `PORT`, `STOCKFISH_PATH`, `CLAUDE_PATH`, `CLAUDE_MODEL` (default `sonnet`).

## Modes

- **Play**: a game against Stockfish. Levels 1-2 use Stockfish's Skill Level; Elo 1400-2400 use `UCI_Elo`; Full strength is unrestricted; Adaptive moves up a level after a win and down after a loss.
- **Openings**: 27 major openings. The engine plays the book moves and tells you when you leave the line; deviations go into review.
- **Courses**: four original courses (tactics, checkmates, endgames, thinking process; 92 exercises), modelled on well-known curricula with sources credited. "Line" exercises follow a fixed solution; "playout" exercises are played out against Stockfish. Missed exercises join the review queue.
- **Review**: spaced repetition of your mistakes and missed exercises (1, 3, 7, 16, 35 days; a miss resets the card), your rating estimate, and today's plan.

## Help while you play

- **Move colours** (toggle): pick up a piece and its squares turn green (fine), amber (dubious) or red (losing).
- **Hint**: first press circles the piece, second press shows the move.
- **Take back** undoes your last move and the reply.
- **Resign** ends the game as a loss (after a confirm); it counts for the rating like any other loss.
- **Show engine lines**: Stockfish's top lines with evaluations, updated after every move. Off by default because it gives away exercise answers.
- **Continue against engine**: turns any position on the board (game, exercise, opening, review) into a normal game, playing the side to move.
- **Drawing**: right-click drag for an arrow, right-click a square to circle it (Shift/Alt/Ctrl change the colour), left-click clears.
- **Engine log** (bottom right): the search running right now, and every finished search by both engines with depth, positions searched, speed, time, hash use and the lines explored.
- **Pre-move checklist** (toggle, on by default): in positions where a thinking habit is at stake (a capture is available, they just captured, you're in check, it's an endgame), short reminders appear under the board. Built from the board alone, without the engine, so it doesn't count as help.
- **Line previews**: hover over a move in the scoresheet, an engine line, or a line in Claude's explanation, and a small board plays it through.
- **Engine settings** (Play tab): opponent thinking time, analysis depth, number of engine lines, CPU threads, hash memory.

While you think, Stockfish also analyses the positions after its top three moves, so when you play one of them your move is judged at once.

Mistakes are judged by the drop in win chance (lichess's curve and 5/10/15-point thresholds), so a big eval drop in an already won position is not a blunder. Clicking a marked move asks for your own guess first, then Claude explains using Stockfish's best line, top three lines, refutation, your habit tags and rating estimate. The reply streams in with a timer, and "Claude is thinking" opens to show exactly what was sent. Claude tags every line with the position it starts from; the app checks each one with chess.js and shows illegal lines as plain text.

## Your data

Everything stays on this Mac in `data/` (git-ignored; back it up to keep your history):

- `mistakes.json`: game mistakes, opening deviations and missed exercises, with their review schedule.
- `profile.json`: course progress, adaptive level, moves played per day, engine settings.
- `games.json`: finished games from the start position, for the rating estimate.
- `research.json`: web research per weakness, with quotes checked against their source pages.

## Today's plan

1. Each mistake is named from Stockfish's own lines, not by Claude: a piece left to be taken, an opponent threat already on the board that was ignored, a missed capture or check, king safety, the opening, the endgame, or otherwise a calculation error.
2. Weaknesses are weighted (blunder 3, mistake 2, inaccuracy 1) and tracked as mistakes per 100 of your moves, this fortnight against the last.
3. The plan sends you to due reviews, then to the course lessons that train your top weaknesses.
4. For the top two weaknesses, Claude searches the web for what worked for players with the same problem. Every finding must carry a sentence copied from its source; the app downloads the page and drops findings whose quote isn't there. Runs in the background at startup, redone every two weeks.

## Thinking habits

Game mistakes are also tagged with the habits they broke, from [10 other ways to improve at chess](https://www.banterly.net/2023/03/12/how-to-improve-at-chess-even-more/), using the engine's moves: snap capture (took when a quiet move was better), poisoned capture (the capture was punished at once), passive king in the endgame, missed double threat, missed forcing move. The Review tab counts them. The article's other five habits (knight recaptures, trapping pieces, unnatural moves, damaging your structure, dropping old ideas) can't be detected reliably from the moves, so they appear only in the checklist.

## CI

GitHub Actions (`.github/workflows/ci.yml`) installs Stockfish, lints and runs the tests on every push and pull request. Pushing a tag like `v1.0.0` also creates a GitHub release; there is nothing to deploy, since the app runs on your own Mac. The slow course check (`npm run verify-courses`) is not run in CI.

## Rating estimate

A Bayesian performance rating from finished, unassisted games (no hints, take backs, square colours or engine lines) played from the start against the Elo levels, starting from a prior of 1450 ± 400. It shows the estimate, a 90% range and its history. It is on Stockfish's Elo scale (calibrated against engines at longer time controls), not chess.com's, and with the default 0.3 s per move the levels likely play below their label. Accuracy (lichess formula) is shown but not converted to Elo, since it predicts rating poorly on its own. After 10 even games the range is still about ±180.
