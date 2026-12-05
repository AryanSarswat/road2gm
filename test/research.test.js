import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parseResearch, pageSays } from '../src/coach.js';

test('research findings carry their own source and quote', () => {
  const { findings, drill } = parseResearch(`Here is what I found.
FINDING: Coaches teach a pass-move check. | Looking for Trouble | https://example.com/a | "Ask what your opponent would do if it were their move again."
FINDING: no quote here | Title | https://example.com/b
DRILL: Before each move, name the opponent's checks, captures and threats.`);
  assert.equal(findings.length, 1); // a finding without a quote can't be checked, so it is dropped
  assert.equal(findings[0].url, 'https://example.com/a');
  assert.equal(drill, "Before each move, name the opponent's checks, captures and threats.");
});

test('a quote counts only if the page really says it', () => {
  const page = '<p>Ask what your <em>opponent</em> would do&nbsp;if it were their move again.</p>';
  assert.ok(pageSays(page, 'Ask what your opponent would do if it were their move again.'));
  assert.ok(!pageSays(page, 'Ask what your opponent would do if it were their move twice.'));
  assert.ok(!pageSays(page, 'opponent')); // too short to prove anything
});
