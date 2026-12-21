import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import MapView, { Marker } from 'react-native-maps';
import { COLORS } from '../theme/tokens';

export function NativeMapPanel({ region, onRegionChangeComplete, markers, onSelectCluster, onSelectMarker }) {
  return (
    <MapView
      style={StyleSheet.absoluteFill}
      region={region}
      onRegionChangeComplete={onRegionChangeComplete}
    >
      {markers.map((m) => (
        <Marker
          key={m.id}
          coordinate={{ latitude: m.lat, longitude: m.lng }}
          onPress={() => {
            if (m.type === 'cluster') {
              onSelectCluster(m);
            } else {
              onSelectMarker(m);
            }
          }}
        >
          <View style={[styles.markerPin, { backgroundColor: m.color || COLORS.brandGreen }]}>
            <Text style={styles.markerPinText}>{m.type === 'cluster' ? m.count : '1'}</Text>
          </View>
        </Marker>
      ))}
    </MapView>
  );
}

const styles = StyleSheet.create({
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
