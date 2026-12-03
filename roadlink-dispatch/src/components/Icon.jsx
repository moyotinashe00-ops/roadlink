// RoadLink's button icons: a 24-unit grid, 2-unit strokes with round ends, drawn in the text colour.
// Decorative beside a label (aria-hidden); a button with only an icon must carry its own aria-label.
const PATHS = {
  report: 'M12 3 22 20H2Z M12 9.5V14 M12 16.5V17.5',
  ambulance: 'M2 7h11v10H2Z M13 10h4l4 4v3h-8 M6 9.5v5 M3.5 12h5 M6 19.5a1.5 1.5 0 1 0 0-.01 M17 19.5a1.5 1.5 0 1 0 0-.01',
  police: 'M12 2 20 5v6c0 5-3.5 9-8 11-4.5-2-8-6-8-11V5Z M8.5 13.5 12 10l3.5 3.5',
  hospital: 'M3 3h18v18H3Z M8.5 7.5v9 M15.5 7.5v9 M8.5 12h7',
  bay: 'M2 18V7 M2 13h20v5 M22 13v-2a3 3 0 0 0-3-3h-8v5 M6.5 10.5a1.5 1.5 0 1 0 0-.01',
  divert: 'M4 20V10a5 5 0 0 1 5-5h9 M14 1l4 4-4 4',
  admit: 'M4 12.5 9.5 18 20 6',
  note: 'M4 3h12l4 4v14H4Z M8 11h8 M8 15h8 M8 7h4',
  handover: 'M3 8h15 M14 4l4 4-4 4 M21 16H6 M10 12l-4 4 4 4',
  wall: 'M2 4h20v13H2Z M8 21h8 M12 17v4 M6 8h7 M6 12h12',
  print: 'M6 9V2h12v7 M6 17H2V9h20v8h-4 M6 14h12v8H6Z',
  call: 'M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1Z',
  plus: 'M12 4v16 M4 12h16',
  close: 'M4 4h16v16H4Z M8 12l3 3 5-6',
  sound: 'M3 9h4l5-4v14l-5-4H3Z M16 9a4 4 0 0 1 0 6 M19 6a8 8 0 0 1 0 12',
  mute: 'M3 9h4l5-4v14l-5-4H3Z M16 9l6 6 M22 9l-6 6',
  key: 'M14.5 9.5a4.5 4.5 0 1 0-1.3 3.2L21 20.5 M17 17l2-2 M19 19l1.5-1.5 M10 8.5a.5.5 0 1 0 0-.01',
  out: 'M10 4H4v16h6 M15 8l4 4-4 4 M19 12H9',
  admin: 'M4 21V10 M10 21V4 M16 21v-7 M22 21H2',
  sun: 'M12 16a4 4 0 1 0 0-8 4 4 0 0 0 0 8Z M12 2v2 M12 20v2 M4.9 4.9l1.4 1.4 M17.7 17.7l1.4 1.4 M2 12h2 M20 12h2 M4.9 19.1l1.4-1.4 M17.7 6.3l1.4-1.4',
  moon: 'M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5Z',
  auto: 'M12 3a9 9 0 1 0 0 18Z M12 3a9 9 0 0 1 0 18',
  timeline: 'M12 7v5l3 2 M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18Z',
  send: 'M3 11 21 3l-8 18-2-8Z',
};

export default function Icon({ name, size = 18 }) {
  return (
    <svg className="ico" viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="2"
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      <path d={PATHS[name]} />
    </svg>
  );
}
