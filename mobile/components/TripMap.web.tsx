import { useEffect, useRef } from 'react';
import { View } from 'react-native';
import type * as Leaflet from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { API_URL } from '@/lib/api';
import type { Place, Route } from '@/lib/trip';
import { useColors } from '@/theme/tokens';

/**
 * The map in the browser: OpenStreetMap tiles (through Pockit's own server, so
 * the site's security policy holds and your location isn't sent to a third
 * party), the start and destination marked, and the route drawn between them.
 * Leaflet loads only when a map is shown. On the iPhone, Apple Maps is used.
 */
export function TripMap({ from, to, route, color }: { from: Place | null; to: Place | null; route: Route | null; color: string }) {
  const c = useColors();
  const host = useRef<View>(null);
  const L = useRef<typeof Leaflet | null>(null);
  const map = useRef<Leaflet.Map | null>(null);
  const layer = useRef<Leaflet.LayerGroup | null>(null);

  function draw() {
    const lib = L.current, m = map.current, g = layer.current;
    if (!lib || !m || !g) return;
    g.clearLayers();
    const pin = (p: Place, fill: string, label: string) => lib.circleMarker([p.lat, p.lon], { radius: 8, color: '#ffffff', weight: 3, fillColor: fill, fillOpacity: 1 })
      .bindTooltip(`${label}: ${p.name}`, { direction: 'top', offset: [0, -8] }).addTo(g);
    const line = (route?.points ?? []).map(([lat, lon]) => [lat, lon] as [number, number]);
    if (line.length > 1) lib.polyline(line, { color, weight: 5, opacity: 0.9, lineJoin: 'round' }).addTo(g);
    if (from) pin(from, '#1b7f50', 'Start');
    if (to) pin(to, color, 'Destination');
    const all: [number, number][] = line.length > 1 ? line : [from, to].filter((p): p is Place => Boolean(p)).map((p) => [p.lat, p.lon]);
    if (all.length > 1) m.fitBounds(lib.latLngBounds(all), { padding: [28, 28] });
    else if (all.length === 1) m.setView(all[0]!, 12);
  }

  useEffect(() => {
    let alive = true;
    void import('leaflet').then((mod) => {
      const lib = (mod as unknown as { default?: typeof Leaflet }).default ?? (mod as unknown as typeof Leaflet);
      const el = host.current as unknown as HTMLElement | null;
      if (!alive || !el || map.current) return;
      L.current = lib;
      map.current = lib.map(el, { zoomControl: true, scrollWheelZoom: false, attributionControl: true }).setView([43.65, -79.38], 8);
      lib.tileLayer(`${API_URL}/api/map/tiles/{z}/{x}/{y}.png`, { maxZoom: 19, attribution: '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap</a> contributors' }).addTo(map.current);
      layer.current = lib.layerGroup().addTo(map.current);
      draw();
    });
    return () => { alive = false; map.current?.remove(); map.current = null; };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { draw(); }, [from?.lat, from?.lon, to?.lat, to?.lon, route]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <View accessibilityLabel={from && to ? `Map of the route from ${from.name} to ${to.name}` : 'Map'}
      style={{ height: 260, borderRadius: 18, overflow: 'hidden', backgroundColor: c.surface2, borderWidth: 1, borderColor: c.border }}>
      <View ref={host} style={{ flex: 1 }} />
    </View>
  );
}
