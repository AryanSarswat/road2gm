import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ENGINE_SETTINGS, withDefaults, mergeEngineSettings, updateProfile } from '../src/settings.js';

test('engine settings default to what the app used before they were configurable', () => {
  assert.deepEqual(withDefaults(), { opponentMs: 300, analysisDepth: 16, lines: 3, Threads: 1, Hash: 16 });
  assert.equal(withDefaults({ analysisDepth: 20 }).analysisDepth, 20);
});

test('only known settings with whole numbers in range reach Stockfish', () => {
  assert.deepEqual(mergeEngineSettings({ Hash: 64 }, { Threads: 2 }), { Hash: 64, Threads: 2 });
  assert.throws(() => mergeEngineSettings({}, { Threads: ENGINE_SETTINGS.Threads[2] + 1 }), /Threads/);
  assert.throws(() => mergeEngineSettings({}, { analysisDepth: 16.5 }));
  assert.throws(() => mergeEngineSettings({}, { 'Skill Level': 20 })); // unknown names could be any UCI option
});

test('profile updates merge course progress and count moves per day', () => {
  const now = new Date('2026-12-05T12:00:00Z');
  const p = updateProfile({ courseProgress: { 'tactics/0/0': 'missed' } }, { courseProgress: { 'tactics/0/1': 'solved' }, movesPlayed: 1 }, 8, now);
  updateProfile(p, { movesPlayed: 1, adaptiveLevel: 3 }, 8, now);
  assert.deepEqual(p.courseProgress, { 'tactics/0/0': 'missed', 'tactics/0/1': 'solved' });
  assert.deepEqual(p.activity, { '2026-12-05': 2 });
  assert.equal(p.adaptiveLevel, 3);
});

test('bad profile writes are refused', () => {
  assert.throws(() => updateProfile({}, { courseProgress: { '../x': 'solved' } }, 8));
  assert.throws(() => updateProfile({}, { courseProgress: { 'tactics/0/0': 'cheated' } }, 8));
  assert.throws(() => updateProfile({}, { adaptiveLevel: 8 }, 8));
  assert.throws(() => updateProfile({}, { movesPlayed: 0 }, 8));
});
