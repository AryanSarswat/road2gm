// Validation for what the browser may write to data/profile.json. Pure: the server does the file I/O.
import os from 'node:os';

// Engine settings the player can change: name -> [default, min, max].
export const ENGINE_SETTINGS = {
  opponentMs: [300, 50, 30_000], // opponent's thinking time per move; Full strength always gets at least a second
  analysisDepth: [16, 8, 30],    // depth for judging your moves, the eval bar and the engine lines
  lines: [3, 1, 5],              // how many engine lines to show
  Threads: [1, 1, os.availableParallelism()],
  Hash: [16, 16, 2048],          // MB
};

export const withDefaults = (saved = {}) =>
  Object.fromEntries(Object.entries(ENGINE_SETTINGS).map(([k, [d]]) => [k, saved[k] ?? d]));

// Throws on an unknown name or an out-of-range value, so nothing invalid ever reaches Stockfish.
export function mergeEngineSettings(saved = {}, update) {
  for (const [k, v] of Object.entries(update)) {
    const [, min, max] = ENGINE_SETTINGS[k] ?? [];
    if (min === undefined || !Number.isInteger(v) || v < min || v > max) throw new Error(`${k} must be a whole number from ${min} to ${max}`);
  }
  return { ...saved, ...update };
}

// Applies { courseProgress, adaptiveLevel, movesPlayed } to the profile in place.
export function updateProfile(profile, { courseProgress = {}, adaptiveLevel, movesPlayed }, levelCount, now = new Date()) {
  for (const [key, result] of Object.entries(courseProgress)) {
    if (!/^[\w-]+\/\d+\/\d+$/.test(key) || !['solved', 'missed'].includes(result)) throw new Error('Bad course progress');
  }
  profile.courseProgress = { ...profile.courseProgress, ...courseProgress };
  if (adaptiveLevel !== undefined) {
    if (!Number.isInteger(adaptiveLevel) || adaptiveLevel < 0 || adaptiveLevel >= levelCount) throw new Error('Bad level');
    profile.adaptiveLevel = adaptiveLevel;
  }
  if (movesPlayed !== undefined) { // denominator for "mistakes per 100 moves"
    if (!Number.isInteger(movesPlayed) || movesPlayed < 1 || movesPlayed > 500) throw new Error('Bad move count');
    const day = now.toISOString().slice(0, 10);
    profile.activity = { ...profile.activity, [day]: (profile.activity?.[day] ?? 0) + movesPlayed };
  }
  return profile;
}
