import React, { useEffect, useRef, useState } from 'react';
import * as maplibregl from 'maplibre-gl';
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { COLORS, RADIUS } from '../theme/tokens';

const OSM_STYLE = {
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

function regionToZoom(region) {
  const delta = Math.max(region?.longitudeDelta || 0.045, 0.001);
  return Math.max(3, Math.min(18, Math.log2(360 / delta)));
}

function zoomAndBoundsToRegion(map) {
  const center = map.getCenter();
  const b = map.getBounds();
  return {
    latitude: center.lat,
    longitude: center.lng,
    latitudeDelta: Math.max(0.003, Math.abs(b.getNorth() - b.getSouth())),
    longitudeDelta: Math.max(0.003, Math.abs(b.getEast() - b.getWest()))
  };
}

export function NativeMapPanel({
  region,
  focusTarget,
  highlightedIssueId,
  markers = [],
  onRegionChangeComplete,
  onSelectCluster,
  onSelectMarker
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const markerObjectsRef = useRef([]);
  const isProgrammaticRef = useRef(false);
  const lastFocusTokenRef = useRef(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState(false);

  const callbacksRef = useRef({ onRegionChangeComplete, onSelectCluster, onSelectMarker });
  callbacksRef.current = { onRegionChangeComplete, onSelectCluster, onSelectMarker };

  // Inject minimal MapLibre container styles once on Web so Metro needs no extra CSS loader
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (document.getElementById('janvaani-maplibre-css')) return;
    const styleEl = document.createElement('style');
    styleEl.id = 'janvaani-maplibre-css';
    styleEl.textContent = `
      .maplibregl-map{position:relative;overflow:hidden;font:12px/20px sans-serif}
      .maplibregl-canvas-container,.maplibregl-canvas{position:absolute;left:0;top:0;width:100%;height:100%}
      .maplibregl-marker{position:absolute;top:0;left:0;will-change:transform}
      .maplibregl-ctrl-bottom-right{position:absolute;right:6px;bottom:6px;z-index:2;pointer-events:auto}
      .maplibregl-ctrl-attrib{background:rgba(255,255,255,0.85);padding:1px 6px;border-radius:6px;font-size:10px;color:#374151}
      .maplibregl-ctrl-attrib a{color:#0E7A5F;text-decoration:none}
      @keyframes janvaani-pulse{0%{box-shadow:0 0 0 0 rgba(253,133,73,0.75)}70%{box-shadow:0 0 0 12px rgba(253,133,73,0)}100%{box-shadow:0 0 0 0 rgba(253,133,73,0)}}
    `;
    document.head.appendChild(styleEl);
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return undefined;
    try {
      if (typeof window !== 'undefined' && typeof maplibregl.setWorkerUrl === 'function') {
        maplibregl.setWorkerUrl(`${window.location.origin}/maplibre-gl-worker.mjs`);
      }
      const map = new maplibregl.Map({
        container: containerRef.current,
        style: OSM_STYLE,
        center: [region?.longitude ?? 73.8475, region?.latitude ?? 18.5308],
        zoom: regionToZoom(region),
        attributionControl: true
      });

      map.on('load', () => {
        setMapReady(true);
        map.resize();
      });

      let ro = null;
      if (typeof ResizeObserver !== 'undefined' && containerRef.current) {
        ro = new ResizeObserver(() => {
          mapRef.current?.resize();
        });
        ro.observe(containerRef.current);
      }

      map.on('moveend', () => {
        if (isProgrammaticRef.current) {
          isProgrammaticRef.current = false;
          return;
        }
        callbacksRef.current.onRegionChangeComplete?.(zoomAndBoundsToRegion(map));
      });

      map.on('error', () => {
        // Keep interactive marker overlays alive even if external tile server is slow/unreachable
      });

      mapRef.current = map;
      return () => {
        if (ro) ro.disconnect();
        markerObjectsRef.current.forEach((m) => m.remove());
        markerObjectsRef.current = [];
        map.remove();
        mapRef.current = null;
      };
    } catch {
      setMapError(true);
      return undefined;
    }
  }, []);

  // Fly/jump smoothly when Explore triggers an external target (Locate, Jump to Active Zone, or Feed -> View on Map)
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    if (focusTarget?.token && focusTarget.token !== lastFocusTokenRef.current) {
      lastFocusTokenRef.current = focusTarget.token;
      isProgrammaticRef.current = true;
      map.easeTo({
        center: [focusTarget.longitude, focusTarget.latitude],
        zoom: focusTarget.zoom || 15.2,
        duration: 450
      });
      return;
    }

    if (region) {
      const curr = map.getCenter();
      const targetZoom = regionToZoom(region);
      const dist = Math.abs(curr.lat - region.latitude) + Math.abs(curr.lng - region.longitude);
      if (dist > 0.0025 || Math.abs(map.getZoom() - targetZoom) > 0.6) {
        isProgrammaticRef.current = true;
        map.easeTo({
          center: [region.longitude, region.latitude],
          zoom: targetZoom,
          duration: 300
        });
      }
    }
  }, [region?.latitude, region?.longitude, region?.longitudeDelta, focusTarget?.token]);

  // Render severity & cluster pins on MapLibre GL canvas
  useEffect(() => {
    const map = mapRef.current;
    if (!map || typeof document === 'undefined') return;

    markerObjectsRef.current.forEach((m) => m.remove());
    markerObjectsRef.current = [];

    markers.forEach((m) => {
      const el = document.createElement('button');
      el.type = 'button';
      const isCluster = m.type === 'cluster';
      const issueObj = m.preview || m;
      const isHighlighted = !isCluster && highlightedIssueId && String(issueObj.id) === String(highlightedIssueId);

      el.setAttribute('aria-label', isCluster ? `Cluster of ${m.count} issues` : `${m.title || 'Issue'} marker`);
      el.style.width = isCluster ? '36px' : isHighlighted ? '36px' : '28px';
      el.style.height = isCluster ? '36px' : isHighlighted ? '36px' : '28px';
      el.style.borderRadius = '9999px';
      el.style.backgroundColor = isHighlighted ? '#000000' : m.color || COLORS.brandGreen;
      el.style.border = isHighlighted ? `3px solid ${COLORS.primaryOrange}` : '2.5px solid #FFFFFF';
      el.style.color = '#FFFFFF';
      el.style.fontWeight = '800';
      el.style.fontSize = '11px';
      el.style.display = 'flex';
      el.style.alignItems = 'center';
      el.style.justifyContent = 'center';
      el.style.cursor = 'pointer';
      el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.28)';
      if (isHighlighted) {
        el.style.animation = 'janvaani-pulse 1.8s infinite';
      }
      el.textContent = isCluster ? String(m.count) : isHighlighted ? '★' : '1';

      el.addEventListener('click', (e) => {
        e.stopPropagation();
        if (isCluster) {
          callbacksRef.current.onSelectCluster?.(m);
        } else {
          callbacksRef.current.onSelectMarker?.(issueObj);
        }
      });

      const marker = new maplibregl.Marker({ element: el })
        .setLngLat([m.lng, m.lat])
        .addTo(map);
      markerObjectsRef.current.push(marker);
    });
  }, [markers, highlightedIssueId]);

  if (mapError) {
    return (
      <View style={styles.webMapFallback}>
        <Text style={styles.fallbackTitle}>
          OpenStreetMap Viewport ({markers.length} items in current boundary)
        </Text>
        <ScrollView style={{ width: '100%' }}>
          {markers.map((m) => (
            <TouchableOpacity
              key={m.id}
              style={styles.fallbackPinRow}
              onPress={() => {
                if (m.type === 'cluster') onSelectCluster(m);
                else onSelectMarker(m.preview || m);
              }}
            >
              <View style={[styles.legendDot, { backgroundColor: m.color }]} />
              <Text style={{ flex: 1, fontWeight: '600', color: COLORS.textPrimary }}>
                {m.type === 'cluster' ? `Cluster (${m.count} issues)` : m.title}
              </Text>
              <Text style={{ fontSize: 11, color: COLORS.textSecondary }}>{m.severity}</Text>
            </TouchableOpacity>
          ))}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={styles.container} testID="osm-maplibre-panel">
      <div
        ref={containerRef}
        style={{ width: '100%', maxWidth: '100%', height: '100%', overflow: 'hidden', position: 'relative', minHeight: 260 }}
      />
      <View style={styles.statusChip} pointerEvents="none">
        <Text style={styles.statusChipText}>
          OSM + MapLibre • {markers.length} {markers.length === 1 ? 'pin' : 'pins'}
          {!mapReady ? ' • Loading' : ''}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, width: '100%', height: '100%', overflow: 'hidden', position: 'relative', backgroundColor: '#E5EAE6' },
  statusChip: {
    position: 'absolute',
    bottom: 8,
    left: 10,
    backgroundColor: 'rgba(20, 30, 43, 0.84)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill
  },
  statusChipText: { color: '#FFF', fontSize: 10, fontWeight: '700' },
  webMapFallback: { flex: 1, padding: 14, paddingTop: 48 },
  fallbackTitle: { fontSize: 13, fontWeight: '700', color: COLORS.textPrimary, marginBottom: 8 },
  fallbackPinRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#FFF',
    padding: 10,
    borderRadius: RADIUS.md,
    marginBottom: 6
  },
  legendDot: { width: 8, height: 8, borderRadius: 4 }
});
