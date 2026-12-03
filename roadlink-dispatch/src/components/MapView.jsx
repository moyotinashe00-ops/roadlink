import { useEffect, useRef } from 'react';
import L from 'leaflet';
import { SEVERITY } from '../lib/format.js';

const HARARE = [-17.8292, 31.0522];
// Map tiles: OpenStreetMap by default. Set VITE_TILE_URL to a local or paid tile server for a busy control room
// (the public OSM servers ask heavy users to run their own; it must send CORS headers, as OSM does). Tiles are
// cached by public/tile-sw.js once seen.
const TILE_URL = import.meta.env.VITE_TILE_URL || 'https://tile.openstreetmap.org/{z}/{x}/{y}.png';
const TILE_ATTRIBUTION = import.meta.env.VITE_TILE_ATTRIBUTION || '&copy; OpenStreetMap contributors';
const STALE_MS = 10 * 60 * 1000;

// Tooltips are built as DOM text, never as HTML: descriptions and names come from the public.
const tip = (text) => { const el = document.createElement('span'); el.textContent = text; return el; };

const incidentIcon = (severity, selected) => L.divIcon({
  className: '', iconSize: [30, 30], iconAnchor: [15, 15],
  html: `<span class="pin pin--${(SEVERITY[severity] || SEVERITY.minor).tone}${selected ? ' pin--sel' : ''}"></span>`,
});
const fleetIcon = (kind, available, stale) => L.divIcon({
  className: '', iconSize: [24, 24], iconAnchor: [12, 12],
  html: `<span class="veh veh--${kind}${available ? '' : ' veh--busy'}${stale ? ' veh--stale' : ''}">${kind === 'ambulance' ? '+' : 'P'}</span>`,
});

/**
 * Live map: incidents (coloured by severity), ambulances and police units, and a pin the dispatcher drops
 * when entering a phoned-in report. All state comes from props; the map only draws it.
 */
/** Black-spot tier by weighted score (a death counts 5, critical 3, serious 2, minor 1); colours live in styles.css. */
const spotTier = (score) => (score >= 10 ? 'high' : score >= 5 ? 'mid' : 'low');

export default function MapView({ incidents, fleet, selectedId, onSelect, pickMode, picked, onPick, hotspots = null, onToggleHotspots }) {
  const host = useRef(null);
  const map = useRef(null);
  const layers = useRef({});
  const fitted = useRef(false);
  const handlers = useRef({});
  handlers.current = { onSelect, onPick, pickMode, onToggleHotspots };
  const toggleButton = useRef(null);

  useEffect(() => {
    const m = L.map(host.current, { center: HARARE, zoom: 12, zoomControl: true });
    // crossOrigin: tiles are fetched with CORS, so the tile cache gets readable copies. Without it the browser hands
    // the cache sealed ("opaque") responses, which Chrome counts as megabytes each against the storage quota.
    L.tileLayer(TILE_URL, { maxZoom: 19, attribution: TILE_ATTRIBUTION, crossOrigin: true }).addTo(m);
    layers.current = { hotspots: L.layerGroup().addTo(m), incidents: L.layerGroup().addTo(m), fleet: L.layerGroup().addTo(m), picked: L.layerGroup().addTo(m) };
    // A map button that shows where crashes keep happening (the last 90 days).
    const Toggle = L.Control.extend({
      onAdd() {
        const b = L.DomUtil.create('button', 'map-toggle');
        b.type = 'button';
        b.textContent = 'Black spots';
        b.setAttribute('aria-pressed', 'false');
        L.DomEvent.disableClickPropagation(b);
        L.DomEvent.on(b, 'click', () => handlers.current.onToggleHotspots && handlers.current.onToggleHotspots());
        toggleButton.current = b;
        return b;
      },
    });
    new Toggle({ position: 'topright' }).addTo(m);
    m.on('click', (e) => { if (handlers.current.pickMode) handlers.current.onPick({ lat: e.latlng.lat, lng: e.latlng.lng }); });
    map.current = m;
    return () => { m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const g = layers.current.incidents;
    if (!g) return;
    g.clearLayers();
    incidents.forEach((i) => {
      const label = `${i.reference_number}: ${(SEVERITY[i.severity] || SEVERITY.minor).label}`;
      // Tab reaches each incident pin and Enter opens it (Leaflet gives keyboard markers role="button").
      const marker = L.marker([i.lat, i.lng], {
        icon: incidentIcon(i.severity, i.id === selectedId), zIndexOffset: i.id === selectedId ? 1000 : 0, title: label, alt: label, keyboard: true,
      });
      marker.bindTooltip(tip(label));
      marker.on('click', () => handlers.current.onSelect(i.id));
      marker.addTo(g);
    });
    if (!fitted.current && incidents.length && map.current) {
      fitted.current = true;
      map.current.fitBounds(L.latLngBounds(incidents.map((i) => [i.lat, i.lng])), { padding: [60, 60], maxZoom: 15 });
    }
  }, [incidents, selectedId]);

  useEffect(() => {
    const g = layers.current.fleet;
    if (!g) return;
    g.clearLayers();
    const draw = (list, kind) => list.filter((r) => r.lat != null && r.lng != null).forEach((r) => {
      const stale = !r.location_updated_at || Date.now() - new Date(r.location_updated_at).getTime() > STALE_MS;
      const m = L.marker([r.lat, r.lng], { icon: fleetIcon(kind, r.is_available, stale), zIndexOffset: -100, keyboard: false });
      m.bindTooltip(tip(`${r.plate_number || r.name}${r.is_available ? ' (available)' : ' (busy)'}${stale ? ', old position' : ''}`));
      m.addTo(g);
    });
    draw(fleet.ambulances, 'ambulance');
    draw(fleet.police, 'police');
  }, [fleet]);

  useEffect(() => {
    const g = layers.current.hotspots;
    if (!g) return;
    g.clearLayers();
    if (toggleButton.current) {
      toggleButton.current.setAttribute('aria-pressed', hotspots ? 'true' : 'false');
      toggleButton.current.classList.toggle('map-toggle--on', !!hotspots);
    }
    (hotspots || []).forEach((s) => {
      // Sized in screen pixels, not metres, so a black spot stays visible at city zoom and never hides under a pin.
      const c = L.circleMarker([s.lat, s.lng], {
        radius: Math.min(44, 18 + 5 * s.count), className: `spot spot--${spotTier(s.score)}`, weight: 2, fillOpacity: 0.2, dashArray: '4 4',
        interactive: true, bubblingMouseEvents: false,
      });
      const worst = [s.fatal && `${s.fatal} fatal`, s.critical && `${s.critical} critical`, s.serious && `${s.serious} serious`].filter(Boolean).join(', ');
      c.bindTooltip(tip(`${s.count} crashes here in 90 days${worst ? ` (${worst})` : ''}; last ${new Date(s.last_at).toLocaleDateString()}`));
      c.addTo(g);
    });
  }, [hotspots]);

  useEffect(() => {
    const g = layers.current.picked;
    if (!g) return;
    g.clearLayers();
    if (picked) L.marker([picked.lat, picked.lng], { icon: incidentIcon('serious', true), keyboard: false, title: 'New report location' }).addTo(g);
  }, [picked]);

  useEffect(() => {
    const i = incidents.find((x) => x.id === selectedId);
    if (i && map.current) map.current.flyTo([i.lat, i.lng], Math.max(map.current.getZoom(), 14), { duration: 0.6 });
    // Only when the selection changes: not on every live update to the same incident.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedId]);

  return <div ref={host} className={`map${pickMode ? ' map--pick' : ''}`} role="region" aria-label="Map of incidents and vehicles" />;
}
