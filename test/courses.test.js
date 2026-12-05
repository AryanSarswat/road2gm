// Fast structural check of every course; `npm run verify-courses` does the slow Stockfish check.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Chess } from 'chess.js';

const dir = new URL('../src/courses/', import.meta.url);
const courses = fs.readdirSync(dir).filter(f => f.endsWith('.json')).map(f => [f, JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'))]);
const uci = m => ({ from: m.slice(0, 2), to: m.slice(2, 4), promotion: m[4] });

test('course ids are unique', () => {
  const ids = courses.map(([, c]) => c.id);
  assert.equal(new Set(ids).size, ids.length);
});

for (const [file, course] of courses) {
  test(`${file}: every position is legal and every solution and accepted move can be played`, () => {
    course.lessons.forEach((lesson, li) => lesson.exercises.forEach((ex, ei) => {
      const where = `${course.id} lesson ${li + 1} exercise ${ei + 1}`;
      const chess = new Chess(ex.fen); // throws on an invalid FEN
      assert.ok(ex.prompt, `${where}: prompt`);
      if (ex.type === 'playout') return assert.ok(['mate', 'draw'].includes(ex.goal), `${where}: goal`);
      ex.solution.forEach((move, i) => {
        for (const alt of ex.accept?.[i] ?? []) {
          assert.ok(new Chess(chess.fen()).move(uci(alt)), `${where}: accepted ${alt}`);
        }
        assert.doesNotThrow(() => chess.move(uci(move)), `${where}: ${move}`);
      });
    }));
  });
}
