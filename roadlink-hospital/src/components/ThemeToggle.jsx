import { useState } from 'react';
import { applyTheme, currentChoice } from '../lib/theme.js';
import Icon from './Icon.jsx';

const CHOICES = [
  { value: 'auto', label: 'Auto', icon: 'auto', hint: "Follow this computer's setting" },
  { value: 'light', label: 'Light', icon: 'sun', hint: 'Light colours, for bright rooms' },
  { value: 'dark', label: 'Dark', icon: 'moon', hint: 'Dark colours, for a dark room or a night shift' },
];

/** Auto, Light or Dark. Auto follows the computer; a choice is remembered on this computer. */
export default function ThemeToggle() {
  const [choice, setChoice] = useState(currentChoice);
  return (
    <div className="themes" role="group" aria-label="Colours">
      {CHOICES.map((c) => (
        <button key={c.value} type="button" className="themes__opt" title={c.hint} aria-pressed={choice === c.value}
          onClick={() => { applyTheme(c.value === 'auto' ? null : c.value); setChoice(c.value); }}>
          <Icon name={c.icon} size={16} />{c.label}
        </button>
      ))}
    </div>
  );
}
