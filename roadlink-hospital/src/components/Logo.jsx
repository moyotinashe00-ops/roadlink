import { useId } from 'react';

// RoadLink's marks: a rounded tile, a route line that bends into a round station, and the part's glyph in the
// station. The colours are brand tokens (tokens.css) and stay the same in light and dark.
const PARTS = {
  dispatch: { tile: '--brand-cobalt', line: '--brand-paper', node: '--brand-paper', on: '--brand-cobalt', label: 'RoadLink Dispatch',
    glyph: (s) => <path d="M32 21 38 15M33.5 15H38V19.5" {...s(2.1)} /> },
  hospital: { tile: '--brand-amber', line: '--brand-ink', node: '--brand-ink', on: '--brand-amber', label: 'RoadLink Hospital',
    glyph: (s) => <path d="M32.2 14.3V21.7M37.8 14.3V21.7M32.2 18H37.8" {...s(2.1)} /> },
};

export default function Logo({ part, className, title = false }) {
  const p = PARTS[part];
  const clip = useId();
  const fill = (v) => ({ style: { fill: `var(${v})` } });
  const stroke = (v) => (w) => ({ fill: 'none', strokeWidth: w, strokeLinecap: 'round', strokeLinejoin: 'round', style: { stroke: `var(${v})` } });
  return (
    <svg className={className} viewBox="0 0 48 48" {...(title ? { role: 'img', 'aria-label': p.label } : { 'aria-hidden': 'true' })} focusable="false">
      <defs><clipPath id={clip}><rect width="48" height="48" rx="11" /></clipPath></defs>
      <g clipPath={`url(#${clip})`}>
        <rect width="48" height="48" {...fill(p.tile)} />
        <path d="M14 52V30A12 12 0 0 1 26 18H27" {...stroke(p.line)(3.4)} />
        <circle cx="35" cy="18" r="8.6" {...fill(p.node)} />
        {p.glyph(stroke(p.on))}
      </g>
    </svg>
  );
}
