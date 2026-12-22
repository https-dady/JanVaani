import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';

const SEVERITY_COLORS = {
  CRITICAL: '#EF4444',
  HIGH: '#FD8549',
  MEDIUM: '#FFC123',
  LOW: '#10B981'
};

const OSM_RASTER_STYLE = {
  version: 8,
  sources: {
    osm: {
      type: 'raster',
      tiles: ['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],
      tileSize: 256,
      attribution: '© OpenStreetMap contributors'
    }
  },
  layers: [
    {
      id: 'osm-tiles',
      type: 'raster',
      source: 'osm',
      minzoom: 0,
      maxzoom: 19
    }
  ]
};

export function GeoHeatmapCanvas({ issues = [], heatmapPoints = [], onSelectIssue }) {
  const [selectedId, setSelectedId] = useState(null);
  const [mapError, setMapError] = useState(false);
  const mapContainerRef = useRef(null);
  const mapRef = useRef(null);
  const markersRef = useRef([]);

  const validIssues = useMemo(
    () =>
      issues.filter(
        (i) =>
          i.coordinates &&
          Number.isFinite(Number(i.coordinates.lat)) &&
          Number.isFinite(Number(i.coordinates.lng))
      ),
    [issues]
  );

  const selectedIssue = useMemo(
    () => validIssues.find((i) => i.id === selectedId) || null,
    [validIssues, selectedId]
  );

  const bounds = useMemo(() => {
    const coords = [
      ...validIssues.map((i) => ({ lat: i.coordinates.lat, lng: i.coordinates.lng })),
      ...heatmapPoints.map((h) => ({ lat: h.lat, lng: h.lng }))
    ];
    if (coords.length === 0) {
      return { minLat: 18.5, maxLat: 18.56, minLng: 73.81, maxLng: 73.89, center: [73.8475, 18.5308] };
    }
    const lats = coords.map((c) => c.lat);
    const lngs = coords.map((c) => c.lng);
    const minLat = Math.min(...lats);
    const maxLat = Math.max(...lats);
    const minLng = Math.min(...lngs);
    const maxLng = Math.max(...lngs);
    const padLat = Math.max(0.008, (maxLat - minLat) * 0.2);
    const padLng = Math.max(0.008, (maxLng - minLng) * 0.2);
    return {
      minLat: minLat - padLat,
      maxLat: maxLat + padLat,
      minLng: minLng - padLng,
      maxLng: maxLng + padLng,
      center: [(minLng + maxLng) / 2, (minLat + maxLat) / 2]
    };
  }, [validIssues, heatmapPoints]);

  useEffect(() => {
    if (!mapContainerRef.current || mapRef.current) return undefined;

    try {
      if (typeof window !== 'undefined' && typeof maplibregl.setWorkerUrl === 'function') {
        maplibregl.setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.mjs`);
      }
      const map = new maplibregl.Map({
        container: mapContainerRef.current,
        style: OSM_RASTER_STYLE,
        center: bounds.center,
        zoom: 12.5,
        attributionControl: true
      });
      map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

      map.on('load', () => {
        map.addSource('critical-zones', {
          type: 'geojson',
          data: {
            type: 'FeatureCollection',
            features: heatmapPoints.map((pt) => ({
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [pt.lng, pt.lat] },
              properties: { intensity: pt.intensity || 0.4, count: pt.count || 1 }
            }))
          }
        });
        map.addLayer({
          id: 'critical-zones-halo',
          type: 'circle',
          source: 'critical-zones',
          paint: {
            'circle-radius': ['+', 18, ['*', ['min', ['get', 'count'], 10], 5]],
            'circle-color': '#EF4444',
            'circle-opacity': ['min', 0.42, ['+', 0.14, ['*', ['get', 'intensity'], 0.28]]],
            'circle-blur': 0.55
          }
        });
      });

      map.on('error', () => {
        // Keep markers visible even if remote tile server has transient errors
      });

      mapRef.current = map;
      return () => {
        markersRef.current.forEach((m) => m.remove());
        markersRef.current = [];
        map.remove();
        mapRef.current = null;
      };
    } catch {
      setMapError(true);
      return undefined;
    }
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const src = map.getSource('critical-zones');
    if (src) {
      src.setData({
        type: 'FeatureCollection',
        features: heatmapPoints.map((pt) => ({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [pt.lng, pt.lat] },
          properties: { intensity: pt.intensity || 0.4, count: pt.count || 1 }
        }))
      });
    }
  }, [heatmapPoints]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    validIssues.forEach((iss) => {
      const el = document.createElement('button');
      el.type = 'button';
      el.title = `${iss.issueCode}: ${iss.title} (${iss.severity})`;
      const active = selectedId === iss.id;
      el.style.width = active ? '22px' : '16px';
      el.style.height = active ? '22px' : '16px';
      el.style.borderRadius = '9999px';
      el.style.backgroundColor = SEVERITY_COLORS[iss.severity] || '#0E7A5F';
      el.style.border = active ? '3px solid #000000' : '2.5px solid #FFFFFF';
      el.style.boxShadow = '0 2px 6px rgba(0,0,0,0.32)';
      el.style.cursor = 'pointer';

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        setSelectedId(iss.id);
        onSelectIssue?.(iss);
        map.easeTo({ center: [iss.coordinates.lng, iss.coordinates.lat], duration: 350 });
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([iss.coordinates.lng, iss.coordinates.lat])
        .addTo(map);
      markersRef.current.push(marker);
    });

    if (validIssues.length > 1 && !selectedId) {
      map.fitBounds(
        [
          [bounds.minLng, bounds.minLat],
          [bounds.maxLng, bounds.maxLat]
        ],
        { padding: 48, maxZoom: 14.5, duration: 0 }
      );
    }
  }, [validIssues, selectedId, onSelectIssue, bounds]);

  const recenterMap = () => {
    const map = mapRef.current;
    if (!map) return;
    if (validIssues.length > 1) {
      map.fitBounds(
        [
          [bounds.minLng, bounds.minLat],
          [bounds.maxLng, bounds.maxLat]
        ],
        { padding: 48, maxZoom: 15, duration: 400 }
      );
    } else {
      map.easeTo({ center: bounds.center, zoom: 13.5, duration: 400 });
    }
  };

  const toXY = (lat, lng) => {
    const x = ((lng - bounds.minLng) / Math.max(bounds.maxLng - bounds.minLng, 0.0001)) * 720 + 40;
    const y = 380 - ((lat - bounds.minLat) / Math.max(bounds.maxLat - bounds.minLat, 0.0001)) * 340;
    return { x, y };
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div>
          <div className="text-sm font-extrabold text-slate-900">
            OpenStreetMap + MapLibre Geospatial Hotspot Map
          </div>
          <div className="text-[11px] text-slate-500">
            {validIssues.length} plotted issues • Click any severity marker to inspect details
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-bold">
          {Object.entries(SEVERITY_COLORS).map(([sev, col]) => (
            <span key={sev} className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: col }} />
              {sev}
            </span>
          ))}
          {!mapError ? (
            <button
              type="button"
              onClick={recenterMap}
              className="px-2.5 py-1 rounded-full bg-[#FAF8F3] border border-slate-200 text-[11px] font-bold text-slate-800 hover:bg-slate-100"
            >
              Fit Bounds
            </button>
          ) : null}
        </div>
      </div>

      {!mapError ? (
        <div className="rounded-xl overflow-hidden border border-slate-200 relative">
          <div ref={mapContainerRef} className="w-full h-[360px]" />
        </div>
      ) : (
        <div className="rounded-xl overflow-hidden bg-[#ECEAE2] border border-slate-200">
          <svg viewBox="0 0 800 420" className="w-full h-[360px]">
            {heatmapPoints.map((cell, idx) => {
              const { x, y } = toXY(cell.lat, cell.lng);
              const r = 18 + Math.min(48, cell.count * 12);
              return (
                <circle
                  key={`heat-${idx}`}
                  cx={x}
                  cy={y}
                  r={r}
                  fill="#EF4444"
                  opacity={Math.min(0.45, 0.14 + cell.intensity * 0.3)}
                />
              );
            })}
            {validIssues.map((iss) => {
              const { x, y } = toXY(iss.coordinates.lat, iss.coordinates.lng);
              const active = selectedId === iss.id;
              return (
                <circle
                  key={iss.id}
                  cx={x}
                  cy={y}
                  r={active ? 11 : 8}
                  fill={SEVERITY_COLORS[iss.severity] || '#0E7A5F'}
                  stroke="#FFFFFF"
                  strokeWidth="2.5"
                  className="cursor-pointer"
                  onClick={() => {
                    setSelectedId(iss.id);
                    onSelectIssue?.(iss);
                  }}
                />
              );
            })}
          </svg>
        </div>
      )}

      {selectedIssue ? (
        <div className="mt-3 p-3 rounded-xl bg-[#FAF8F3] border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-extrabold text-[#0E7A5F] mr-2">#{selectedIssue.issueCode}</span>
            <span className="font-bold text-slate-900">{selectedIssue.title}</span>
            <div className="text-slate-500 mt-0.5">
              {selectedIssue.ward?.name || selectedIssue.addressText} • {selectedIssue.status} • Hypes:{' '}
              {selectedIssue.hypeCount}
            </div>
          </div>
          <span className="px-2.5 py-0.5 rounded-full bg-white border font-bold">{selectedIssue.severity}</span>
        </div>
      ) : null}
    </div>
  );
}
