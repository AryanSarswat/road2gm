# Course file format (src/courses/NN-id.json)

```json
{
  "id": "tactics",                      // unique, kebab-case
  "title": "Tactical motifs",
  "summary": "One or two sentences on what the course trains and who it is for.",
  "sources": [{ "title": "...", "url": "https://...", "note": "what we took from it (structure/idea only)" }],
  "lessons": [
    {
      "title": "Knight forks",
      "text": "Original explanation, 2-5 short paragraphs, plain text. The idea, how to spot it, a checklist.",
      "exercises": [
        {
          "fen": "<FEN, side to move = the student>",
          "prompt": "White to move. Win material.",
          "solution": ["e2e4", "e7e5", "..."],   // UCI; even indexes = student, odd = opponent's reply
          "accept": { "2": ["d1h5"] },           // optional: other moves accepted at that solution index
          "expect": "winning",                   // optional final check: "mate" | "winning" | "draw" | "equal"
          "explanation": "Shown after solving: why it works, in one or two sentences."
        },
        {
          "type": "playout",                     // play it out against full-strength Stockfish
          "goal": "mate",                        // "mate" (deliver mate) or "draw" (hold the draw)
          "maxMoves": 20,                        // student moves allowed
          "fen": "...", "prompt": "...", "explanation": "..."
        }
      ]
    }
  ]
}
```

Rules
- Every text is original writing. Do not copy text, diagrams or puzzle sets from books, courses or sites. Positions from public-domain games (pre-1950) or composed by you are fine; never copy a book's exercise list.
- `node scripts/verify-course.js src/courses/<file>.json` must pass (depth 22): each student move is Stockfish's choice and clearly better than any non-accepted alternative, each opponent reply is the critical defence, and `expect` holds.
- JSON must not contain comments.
