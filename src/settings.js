// Player settings: sound volume, quality (automatic or pinned to a level), reduced shake and
// flashes, and the arena last picked on the title. Pure: storage is passed in as a function that
// returns it (reading window.localStorage itself can throw), and every access is in try/catch,
// so blocked or broken storage falls back to the defaults for the session.
import { SETTINGS, QUALITY, ARENA_IDS } from './config.js';

export const SETTINGS_KEY = SETTINGS.key;
export const settingsDefaults = () => ({ ...SETTINGS.defaults });

// Coerce anything (parsed JSON, partial objects, junk) into a valid settings object.
export function normalizeSettings(o) {
  const d = settingsDefaults();
  if (!o || typeof o !== 'object') return d;
  const v = Number(o.volume);
  if (o.volume !== null && Number.isFinite(v)) d.volume = Math.round(Math.min(1, Math.max(0, v)) * 100) / 100;
  const q = o.quality;
  if (q === 'auto') d.quality = 'auto';
  else if (q !== null && q !== '' && Number.isInteger(Number(q)) && Number(q) >= 0 && Number(q) < QUALITY.levels.length) d.quality = Number(q);
  if (typeof o.reduced === 'boolean') d.reduced = o.reduced;
  if (ARENA_IDS.includes(o.arena)) d.arena = o.arena;
  return d;
}

export function loadSettings(getStorage) {
  try {
    const raw = getStorage().getItem(SETTINGS_KEY);
    return normalizeSettings(raw ? JSON.parse(raw) : null);
  } catch { return settingsDefaults(); }
}

// Returns true if the settings were stored.
export function saveSettings(getStorage, s) {
  try { getStorage().setItem(SETTINGS_KEY, JSON.stringify(normalizeSettings(s))); return true; } catch { return false; }
}

// Coerce a stored top 5 into valid rows [{ score, waves, kills, day }], best first; junk rows are dropped.
export function normalizeTop(a) {
  const n = (v) => (Number.isFinite(v) && v > 0 ? Math.floor(v) : 0);
  return (Array.isArray(a) ? a : []).filter((r) => r && n(r.score) > 0)
    .map((r) => ({ score: n(r.score), waves: n(r.waves), kills: n(r.kills), day: String(r.day || '') }))
    .sort((x, y) => y.score - x.score || y.waves - x.waves).slice(0, 5);
}
