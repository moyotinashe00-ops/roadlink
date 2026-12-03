import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/chivo-mono/400.css';
import '@fontsource/chivo-mono/500.css';
import '@fontsource/chivo-mono/800.css';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import App from './App.jsx';
import { applyTheme, loadTheme } from './lib/theme.js';

applyTheme(loadTheme()); // a saved light or dark choice, before the first paint

createRoot(document.getElementById('root')).render(<StrictMode><App /></StrictMode>);

// Keep map tiles already seen, so the map survives a short internet outage (production builds only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register(`${import.meta.env.BASE_URL}tile-sw.js`).catch(() => {}); });
}
