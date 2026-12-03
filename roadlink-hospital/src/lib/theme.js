// Light or dark. With no choice saved the screen follows the computer's setting (tokens.css does that in CSS);
// a choice is saved for this browser only and sets data-theme on <html>.
const KEY = 'roadlink.theme';

export function loadTheme() {
  try { const t = localStorage.getItem(KEY); return t === 'dark' || t === 'light' ? t : null; } catch { return null; }
}

export function applyTheme(theme) {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  try { if (theme) localStorage.setItem(KEY, theme); else localStorage.removeItem(KEY); } catch { /* storage unavailable */ }
}

/** The theme on screen now: the saved choice, else the computer's setting. */
export function currentTheme() {
  const chosen = document.documentElement.dataset.theme;
  if (chosen) return chosen;
  return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}
