import { CONFIG } from './config.js';

export const PIN_KEYS = Array.from({ length: CONFIG.pinCount }, (_, i) => `p${i + 1}`);
export const pinNumber = (key) => Number(String(key).slice(1));

export function isPoint(p) {
  return !!p && Number.isFinite(p.x) && Number.isFinite(p.y);
}

export function distance(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 0–100 points for one pin, or null when the answer for that pin is unknown. */
export function pinScore(guess, truth) {
  if (!isPoint(truth)) return null;
  if (!isPoint(guess)) return 0;
  const { perfectRadius, zeroRadius } = CONFIG.scoring;
  const d = distance(guess, truth);
  if (d <= perfectRadius) return 100;
  if (d >= zeroRadius) return 0;
  return Math.round((100 * (zeroRadius - d)) / (zeroRadius - perfectRadius));
}

export function teamScores(team, answers) {
  const per = {};
  let total = 0;
  for (const k of PIN_KEYS) {
    const s = pinScore(team?.pins?.[k], answers?.[k]);
    per[k] = s;
    if (s != null) total += s;
  }
  return { per, total };
}

export function countPlaced(team) {
  return PIN_KEYS.filter((k) => isPoint(team?.pins?.[k])).length;
}

export function countConfirmed(team) {
  return PIN_KEYS.filter((k) => team?.confirmed?.[k] && isPoint(team?.pins?.[k])).length;
}

export function countAnswers(answers) {
  return PIN_KEYS.filter((k) => isPoint(answers?.[k])).length;
}

/** Sorted leaderboard rows: { id, name, total, per, placed, rank } */
export function leaderboard(teams, answers) {
  const rows = Object.entries(teams || {}).map(([id, t]) => ({
    id,
    name: t?.name || id,
    placed: countPlaced(t),
    ...teamScores(t, answers),
  }));
  rows.sort((a, b) => b.total - a.total || a.name.localeCompare(b.name));
  let rank = 0;
  let prev = null;
  rows.forEach((r, i) => {
    if (r.total !== prev) {
      rank = i + 1;
      prev = r.total;
    }
    r.rank = rank;
  });
  return rows;
}
