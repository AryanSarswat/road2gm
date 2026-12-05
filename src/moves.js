// Move lines as text: UCI to SAN, checking a SAN line, and the <moves from="..."> tags Claude wraps its lines in.
// Shared by the server and the browser.
import { Chess } from 'chess.js';

const uciToMove = uci => ({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] });

// Engine lines come in UCI ("e2e4"); show them as SAN ("e4").
export function pvToSan(fen, pv, plies = 8) {
  const c = new Chess(fen);
  const out = [];
  for (const uci of pv.slice(0, plies)) {
    try { out.push(c.move(uciToMove(uci)).san); } catch { break; }
  }
  return out.join(' ');
}

// "12. Nf3 Nc6 13...Bb4" -> ["Nf3", "Nc6", "Bb4"]: move numbers, dots and !? marks are dropped.
export const sanList = line => line.replace(/\d+\.(\.\.)?/g, ' ').replace(/[!?]+/g, '').split(/\s+/).filter(Boolean);

// The positions a line goes through, or null if any move is illegal from fen (LLMs do invent moves).
export function playLine(fen, sans) {
  const c = new Chess(fen);
  const steps = [];
  for (const san of sans) {
    let m;
    try { m = c.move(san); } catch { return null; }
    steps.push({ san: m.san, fen: c.fen(), lastMove: [m.from, m.to] });
  }
  return steps.length ? steps : null;
}

// Splits Claude's reply into text and move lines. starts maps a tag's from="..." to a FEN.
// A tag that is still streaming in (no closing tag yet) is held back; a line that isn't legal stays plain text.
export function parseTagged(raw, starts) {
  const open = raw.lastIndexOf('<moves');
  const text = open > raw.lastIndexOf('</moves>') ? raw.slice(0, open) : raw;
  const parts = [];
  let at = 0;
  for (const m of text.matchAll(/<moves\s+from="(\w+)">([\s\S]*?)<\/moves>/g)) {
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    const fen = starts[m[1]];
    const steps = fen && playLine(fen, sanList(m[2]));
    parts.push(steps ? { text: m[2].trim(), fen, steps } : { text: m[2].trim(), invalid: true });
    at = m.index + m[0].length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
