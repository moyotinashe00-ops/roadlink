// Auto, light or dark. Auto follows the computer's setting (tokens.css does that in CSS) and saves nothing;
// light or dark is saved for this browser only and sets data-theme on <html>.
const KEY = 'roadlink.theme';

/** The saved choice: 'light', 'dark', or null for Auto. */
export function loadTheme() {
  try { const t = localStorage.getItem(KEY); return t === 'dark' || t === 'light' ? t : null; } catch { return null; }
}

/** Apply a choice: 'light', 'dark', or null (Auto). */
export function applyTheme(theme) {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  try { if (theme) localStorage.setItem(KEY, theme); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

/** What the viewer picked: 'auto', 'light' or 'dark'. */
export function currentChoice() {
  return document.documentElement.dataset.theme || 'auto';
}

/** The colours on screen now: the saved choice, else the computer's setting. */
export function currentTheme() {
  const chosen = document.documentElement.dataset.theme;
  if (chosen) return chosen;
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
