import React, { useEffect, useMemo, useRef, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker, UrlTile } from 'react-native-maps';
import { WebView } from 'react-native-webview';
import { COLORS, RADIUS } from '../theme/tokens';

function regionToZoom(region) {
  const delta = Math.max(region?.longitudeDelta || 0.045, 0.001);
  return Math.max(3, Math.min(18, Math.log2(360 / delta)));
}

function buildMapLibreHtml(initialCenter, initialZoom) {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no"/>
<link href="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.css" rel="stylesheet"/>
<script src="https://unpkg.com/maplibre-gl@4.7.1/dist/maplibre-gl.js"></script>
<style>
  html,body,#map{margin:0;padding:0;width:100%;height:100%;background:#E8ECEF}
  .jv-pin{display:flex;align-items:center;justify-content:center;border-radius:9999px;color:#fff;font-family:sans-serif;font-weight:800;font-size:11px;box-shadow:0 2px 8px rgba(0,0,0,0.32);cursor:pointer}
  @keyframes jvpulse{0%{box-shadow:0 0 0 0 rgba(253,133,73,0.75)}70%{box-shadow:0 0 0 12px rgba(253,133,73,0)}100%{box-shadow:0 0 0 0 rgba(253,133,73,0)}}
</style>
</head>
<body>
<div id="map"></div>
<script>
  (function(){
    var RN = window.ReactNativeWebView;
    function send(payload){ if(RN) RN.postMessage(JSON.stringify(payload)); }
    if(!window.maplibregl){ send({type:'fallback'}); return; }
    var map = new maplibregl.Map({
      container:'map',
      style:{
        version:8,
        sources:{osm:{type:'raster',tiles:['https://tile.openstreetmap.org/{z}/{x}/{y}.png'],tileSize:256,attribution:'© OpenStreetMap'}},
        layers:[{id:'osm',type:'raster',source:'osm',minzoom:0,maxzoom:19}]
      },
      center:[${initialCenter[0]},${initialCenter[1]}],
      zoom:${initialZoom}
    });
    var activeMarkers=[];
    var programmatic=false;
    map.on('load',function(){ send({type:'ready'}); });
    map.on('moveend',function(){
      if(programmatic){ programmatic=false; return; }
      var c=map.getCenter(), b=map.getBounds();
      send({type:'region',region:{
        latitude:c.lat,longitude:c.lng,
        latitudeDelta:Math.max(0.003,Math.abs(b.getNorth()-b.getSouth())),
        longitudeDelta:Math.max(0.003,Math.abs(b.getEast()-b.getWest()))
      }});
    });
    window.__janvaaniUpdate = function(state){
      activeMarkers.forEach(function(m){m.remove();});
      activeMarkers=[];
      (state.markers||[]).forEach(function(m){
        var el=document.createElement('button');
        el.className='jv-pin';
        var isCluster=m.type==='cluster';
        var issue=m.preview||m;
        var hl=!isCluster && state.highlightedIssueId && String(issue.id)===String(state.highlightedIssueId);
        el.style.width=(isCluster||hl)?'34px':'28px';
        el.style.height=(isCluster||hl)?'34px':'28px';
        el.style.backgroundColor=hl?'#000000':(m.color||'#0E7A5F');
        el.style.border=hl?'3px solid #FD8549':'2.5px solid #FFFFFF';
        if(hl) el.style.animation='jvpulse 1.8s infinite';
        el.textContent=isCluster?String(m.count):(hl?'★':'1');
        el.onclick=function(e){
          e.stopPropagation();
          send(isCluster?{type:'cluster',marker:m}:{type:'marker',marker:issue});
        };
        activeMarkers.push(new maplibregl.Marker({element:el}).setLngLat([m.lng,m.lat]).addTo(map));
      });
      if(state.focus){
        programmatic=true;
        map.easeTo({center:[state.focus.longitude,state.focus.latitude],zoom:state.focus.zoom||15.2,duration:450});
      }
    };
  })();
</script>
</body>
</html>`;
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
  const webRef = useRef(null);
  const lastFocusTokenRef = useRef(null);
  const [webReady, setWebReady] = useState(false);
  const [useNativeTilesFallback, setUseNativeTilesFallback] = useState(false);

  const initialHtml = useMemo(
    () =>
      buildMapLibreHtml(
        [region?.longitude ?? 73.8475, region?.latitude ?? 18.5308],
        regionToZoom(region)
      ),
    []
  );

  useEffect(() => {
    if (!webReady || !webRef.current || useNativeTilesFallback) return;
    let nextFocus = null;
    if (focusTarget?.token && focusTarget.token !== lastFocusTokenRef.current) {
      lastFocusTokenRef.current = focusTarget.token;
      nextFocus = focusTarget;
    }
    const payload = JSON.stringify({
      markers,
      highlightedIssueId: highlightedIssueId || null,
      focus: nextFocus
    });
    webRef.current.injectJavaScript(`window.__janvaaniUpdate && window.__janvaaniUpdate(${payload}); true;`);
  }, [webReady, markers, highlightedIssueId, focusTarget?.token, useNativeTilesFallback]);

  // Native react-native-maps + OpenStreetMap UrlTile fallback if offline/WebView CDN blocked
  if (useNativeTilesFallback) {
    return (
      <MapView
        style={StyleSheet.absoluteFill}
        region={region}
        onRegionChangeComplete={onRegionChangeComplete}
      >
        <UrlTile
          urlTemplate="https://tile.openstreetmap.org/{z}/{x}/{y}.png"
          maximumZ={19}
          flipY={false}
        />
        {markers.map((m) => {
          const issueObj = m.preview || m;
          const isHighlighted =
            m.type !== 'cluster' && highlightedIssueId && String(issueObj.id) === String(highlightedIssueId);
          return (
            <Marker
              key={m.id}
              coordinate={{ latitude: m.lat, longitude: m.lng }}
              onPress={() => {
                if (m.type === 'cluster') onSelectCluster(m);
                else onSelectMarker(issueObj);
              }}
            >
              <View
                style={[
                  styles.markerPin,
                  { backgroundColor: isHighlighted ? '#000' : m.color || COLORS.brandGreen },
                  isHighlighted && { borderColor: COLORS.primaryOrange, borderWidth: 3, width: 36, height: 36, borderRadius: 18 }
                ]}
              >
                <Text style={styles.markerPinText}>
                  {m.type === 'cluster' ? m.count : isHighlighted ? '★' : '1'}
                </Text>
              </View>
            </Marker>
          );
        })}
      </MapView>
    );
  }

  return (
    <View style={styles.container}>
      <WebView
        ref={webRef}
        source={{ html: initialHtml }}
        originWhitelist={['*']}
        javaScriptEnabled
        domStorageEnabled
        onError={() => setUseNativeTilesFallback(true)}
        onMessage={(evt) => {
          try {
            const msg = JSON.parse(evt.nativeEvent.data);
            if (msg.type === 'ready') setWebReady(true);
            else if (msg.type === 'fallback') setUseNativeTilesFallback(true);
            else if (msg.type === 'region') onRegionChangeComplete?.(msg.region);
            else if (msg.type === 'cluster') onSelectCluster?.(msg.marker);
            else if (msg.type === 'marker') onSelectMarker?.(msg.marker);
          } catch {
            // Ignore malformed bridge messages
          }
        }}
        style={StyleSheet.absoluteFill}
      />
      <View style={styles.osmBadge} pointerEvents="none">
        <Text style={styles.osmBadgeText}>OSM + MapLibre</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#E5EAE6' },
  osmBadge: {
    position: 'absolute',
    bottom: 10,
    left: 10,
    backgroundColor: 'rgba(20, 30, 43, 0.82)',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: RADIUS.pill
  },
  osmBadgeText: { color: '#FFF', fontSize: 10, fontWeight: '700' },
  markerPin: {
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#FFF'
  },
  markerPinText: { color: '#FFF', fontSize: 12, fontWeight: '800' }
});
