import { useState } from 'react';
import { applyTheme, currentTheme } from '../lib/theme.js';

/** Switches between the light and the night colours. Night suits a dark control room or a night shift. */
export default function ThemeToggle() {
  const [theme, setTheme] = useState(currentTheme);
  const next = theme === 'dark' ? 'light' : 'dark';
  return (
    <button type="button" className="btn btn--ghost" aria-pressed={theme === 'dark'} onClick={() => { applyTheme(next); setTheme(next); }}>
      {theme === 'dark' ? 'Light' : 'Dark'}
    </button>
  );
}
