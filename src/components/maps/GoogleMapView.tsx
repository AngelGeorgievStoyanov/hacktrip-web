'use client';

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { GoogleMap, InfoWindowF, MarkerF, PolylineF } from '@react-google-maps/api';
import { Box, CircularProgress } from '@mui/material';
import { useGoogleMapsLoader } from '@/hooks/useGoogleMapsLoader';
import { useGoogleMapCamera } from '@/hooks/maps/useGoogleMapCamera';
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM, MAP_TRIP_OPTIONS } from '@/constants/maps';
import type { MapPosition } from '@/lib/maps';
import {
  getGoogleMapFrameSx,
  getGoogleMapLoadingSx,
  getGoogleMapContainerStyle,
  GOOGLE_MAP_LOADING_INDICATOR_SIZE,
} from '@/styles/presets/map-controls';

export interface GoogleMapMarker {
  id: string | number;
  position: MapPosition;
  title?: string;
  label?: string;
  draggable?: boolean;
  visible?: boolean;
}

interface GoogleMapViewProps {
  markers?: GoogleMapMarker[];
  path?: MapPosition[];
  center?: MapPosition;
  zoom?: number;
  height?: number | string;
  maxWidth?: number | string;
  options?: google.maps.MapOptions;
  fitBounds?: boolean;
  fitBoundsTrigger?: string | number;
  selectedMarkerId?: string | number | null;
  focusMarkerId?: string | number | null;
  focusZoom?: number;
  onMarkerSelect?: (marker: GoogleMapMarker | null) => void;
  onMarkerDragEnd?: (position: MapPosition, marker: GoogleMapMarker) => void;
  onMapClick?: (position: MapPosition) => void;
  onLoad?: (map: google.maps.Map) => void;
  onUnmount?: () => void;
  renderInfoWindow?: (marker: GoogleMapMarker) => ReactNode;
  showLoading?: boolean;
}

/** Shared renderer for Google Maps loading, camera behavior, markers, paths and map events. */
export function GoogleMapView({
  markers = [],
  path = [],
  center = MAP_DEFAULT_CENTER,
  zoom = MAP_DEFAULT_ZOOM,
  height = 250,
  maxWidth = 600,
  options = MAP_TRIP_OPTIONS as google.maps.MapOptions,
  fitBounds = false,
  fitBoundsTrigger,
  selectedMarkerId = null,
  focusMarkerId = null,
  focusZoom,
  onMarkerSelect,
  onMarkerDragEnd,
  onMapClick,
  onLoad,
  onUnmount,
  renderInfoWindow,
  showLoading = true,
}: GoogleMapViewProps) {
  const { isLoaded } = useGoogleMapsLoader();
  const mapRef = useRef<google.maps.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);

  useGoogleMapCamera({
    map: mapRef.current,
    ready: mapReady,
    markers,
    fitBounds,
    fitBoundsTrigger,
    focusMarkerId,
    center,
    zoom,
    focusZoom,
  });

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || fitBounds || focusMarkerId != null) return;
    map.setCenter(center);
  }, [center.lat, center.lng, fitBounds, focusMarkerId, mapReady]);

  if (!isLoaded) {
    return showLoading ? (
      <Box sx={getGoogleMapLoadingSx(maxWidth, height)}>
        <CircularProgress size={GOOGLE_MAP_LOADING_INDICATOR_SIZE} />
      </Box>
    ) : null;
  }

  const selectedMarker =
    selectedMarkerId == null ? undefined : markers.find((marker) => marker.id === selectedMarkerId);

  return (
    <Box sx={getGoogleMapFrameSx(maxWidth, height)}>
      <GoogleMap
        mapContainerStyle={getGoogleMapContainerStyle(height)}
        center={center}
        zoom={zoom}
        options={options}
        onLoad={(map) => {
          mapRef.current = map;
          setMapReady(true);
          onLoad?.(map);
        }}
        onUnmount={() => {
          mapRef.current = null;
          setMapReady(false);
          onUnmount?.();
        }}
        onClick={(event) => {
          if (event.latLng) onMapClick?.({ lat: event.latLng.lat(), lng: event.latLng.lng() });
        }}
      >
        {path.length > 1 ? <PolylineF path={path} /> : null}
        {markers.map((marker) => (
          <MarkerF
            key={marker.id}
            position={marker.position}
            title={marker.title}
            label={marker.label}
            draggable={marker.draggable}
            visible={marker.visible}
            animation={google.maps.Animation.DROP}
            onClick={() => onMarkerSelect?.(marker)}
            onDragEnd={(event) => {
              if (event.latLng)
                onMarkerDragEnd?.({ lat: event.latLng.lat(), lng: event.latLng.lng() }, marker);
            }}
          />
        ))}
        {selectedMarker && renderInfoWindow ? (
          <InfoWindowF
            position={selectedMarker.position}
            onCloseClick={() => onMarkerSelect?.(null)}
          >
            <Box>{renderInfoWindow(selectedMarker)}</Box>
          </InfoWindowF>
        ) : null}
      </GoogleMap>
    </Box>
  );
}
