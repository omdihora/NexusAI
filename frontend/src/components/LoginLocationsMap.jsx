import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';

function escapeHtml(raw) {
  return String(raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export default function LoginLocationsMap({ markers = [], height = 340 }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerGroupRef = useRef(null);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;

    const map = L.map(containerRef.current, {
      center: [22.5, 78.9],
      zoom: 3,
      minZoom: 2,
      scrollWheelZoom: false,
    });
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 18,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const pts = [];

    markers.forEach((m) => {
      const lat = Number(m?.latitude);
      const lon = Number(m?.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) return;
      pts.push([lat, lon]);

      const count = Number(m.login_count || 1);
      const radius = Math.min(20, Math.max(7, 6 + Math.sqrt(count) * 3));
      const isAlert = Number(m.unusual_count || 0) > 0;

      const circle = L.circleMarker([lat, lon], {
        radius,
        color: isAlert ? '#E11D48' : '#7C3AED',
        weight: 2,
        fillColor: isAlert ? '#FB7185' : '#8B5CF6',
        fillOpacity: 0.45,
      });

      const title = escapeHtml(m.display_location || m.city || m.country || 'Consented Sign-In');
      const usersStr = escapeHtml((m.users || []).join(', '));
      circle.bindPopup(
        `<div style="font-family:Inter,sans-serif;font-size:12px;line-height:1.45;color:#111827">` +
          `<div style="font-weight:700;margin-bottom:2px">${title}</div>` +
          `<div>Logins: <strong>${count}</strong>${isAlert ? ` · <span style="color:#be123c">${m.unusual_count} alert(s)</span>` : ''}</div>` +
          (usersStr ? `<div style="color:#6B7280;margin-top:2px">Users: ${usersStr}</div>` : '') +
          `<div style="color:#9CA3AF;font-size:10px;margin-top:3px">Approx. city grid: ${lat.toFixed(2)}, ${lon.toFixed(2)}</div>` +
        `</div>`
      );
      circle.addTo(group);
    });

    if (pts.length === 1) {
      map.setView(pts[0], 10);
    } else if (pts.length > 1) {
      try {
        map.fitBounds(L.latLngBounds(pts), { padding: [36, 36], maxZoom: 11 });
      } catch {
        // ignore invalid bounds
      }
    }
  }, [markers]);

  return (
    <div
      ref={containerRef}
      style={{ height }}
      className="w-full rounded-xl overflow-hidden border border-[#E5E7EB] bg-[#F8F9FC] z-0"
    />
  );
}
