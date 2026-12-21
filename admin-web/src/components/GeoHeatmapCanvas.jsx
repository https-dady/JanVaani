import React, { useMemo, useState } from 'react';

const SEVERITY_COLORS = {
  CRITICAL: '#EF4444',
  HIGH: '#FD8549',
  MEDIUM: '#FFC123',
  LOW: '#10B981'
};

export function GeoHeatmapCanvas({ issues = [], heatmapPoints = [], onSelectIssue }) {
  const [selectedId, setSelectedId] = useState(null);
  const selectedIssue = useMemo(
    () => issues.find((i) => i.id === selectedId) || null,
    [issues, selectedId]
  );

  const bounds = useMemo(() => {
    const coords = [
      ...issues
        .filter((i) => i.coordinates)
        .map((i) => ({ lat: i.coordinates.lat, lng: i.coordinates.lng })),
      ...heatmapPoints.map((h) => ({ lat: h.lat, lng: h.lng }))
    ];
    if (coords.length === 0) {
      return { minLat: 18.5, maxLat: 18.56, minLng: 73.81, maxLng: 73.89 };
    }
    const lats = coords.map((c) => c.lat);
    const lngs = coords.map((c) => c.lng);
    const padLat = Math.max(0.008, (Math.max(...lats) - Math.min(...lats)) * 0.2);
    const padLng = Math.max(0.008, (Math.max(...lngs) - Math.min(...lngs)) * 0.2);
    return {
      minLat: Math.min(...lats) - padLat,
      maxLat: Math.max(...lats) + padLat,
      minLng: Math.min(...lngs) - padLng,
      maxLng: Math.max(...lngs) + padLng
    };
  }, [issues, heatmapPoints]);

  const toXY = (lat, lng) => {
    const x = ((lng - bounds.minLng) / Math.max(bounds.maxLng - bounds.minLng, 0.0001)) * 720 + 40;
    const y = 380 - ((lat - bounds.minLat) / Math.max(bounds.maxLat - bounds.minLat, 0.0001)) * 340;
    return { x, y };
  };

  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
        <div className="text-sm font-extrabold text-slate-900">
          Geospatial Issue & Critical Zone Heatmap
        </div>
        <div className="flex items-center gap-3 text-xs font-bold">
          {Object.entries(SEVERITY_COLORS).map(([sev, col]) => (
            <span key={sev} className="flex items-center gap-1.5">
              <span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: col }} />
              {sev}
            </span>
          ))}
        </div>
      </div>

      <div className="rounded-xl overflow-hidden bg-[#ECEAE2] border border-slate-200">
        <svg viewBox="0 0 800 420" className="w-full h-[360px]">
          {/* Subtle municipal street grid */}
          {[80, 160, 240, 320].map((y) => (
            <line key={y} x1="0" y1={y} x2="800" y2={y} stroke="#FFFFFF" strokeWidth="3" opacity="0.7" />
          ))}
          {[140, 280, 420, 560, 700].map((x) => (
            <line key={x} x1={x} y1="0" x2={x} y2="420" stroke="#FFFFFF" strokeWidth="3" opacity="0.7" />
          ))}

          {/* Heatmap density halos */}
          {heatmapPoints.map((cell, idx) => {
            const { x, y } = toXY(cell.lat, cell.lng);
            const r = 18 + Math.min(48, cell.count * 12);
            return (
              <g key={`heat-${idx}`}>
                <circle
                  cx={x}
                  cy={y}
                  r={r}
                  fill="#EF4444"
                  opacity={Math.min(0.45, 0.14 + cell.intensity * 0.3)}
                />
              </g>
            );
          })}

          {/* Individual issue markers */}
          {issues
            .filter((i) => i.coordinates)
            .map((iss) => {
              const { x, y } = toXY(iss.coordinates.lat, iss.coordinates.lng);
              const active = selectedId === iss.id;
              return (
                <g
                  key={iss.id}
                  className="cursor-pointer"
                  onClick={() => {
                    setSelectedId(iss.id);
                    onSelectIssue?.(iss);
                  }}
                >
                  <circle
                    cx={x}
                    cy={y}
                    r={active ? 11 : 8}
                    fill={SEVERITY_COLORS[iss.severity] || '#0E7A5F'}
                    stroke="#FFFFFF"
                    strokeWidth="2.5"
                  />
                  <title>{`${iss.issueCode}: ${iss.title} (${iss.severity})`}</title>
                </g>
              );
            })}
        </svg>
      </div>

      {selectedIssue ? (
        <div className="mt-3 p-3 rounded-xl bg-[#FAF8F3] border border-slate-200 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div>
            <span className="font-extrabold text-[#0E7A5F] mr-2">#{selectedIssue.issueCode}</span>
            <span className="font-bold text-slate-900">{selectedIssue.title}</span>
            <div className="text-slate-500 mt-0.5">
              {selectedIssue.ward?.name || selectedIssue.addressText} • {selectedIssue.status} • Hypes: {selectedIssue.hypeCount}
            </div>
          </div>
          <span className="px-2.5 py-0.5 rounded-full bg-white border font-bold">{selectedIssue.severity}</span>
        </div>
      ) : null}
    </div>
  );
}
