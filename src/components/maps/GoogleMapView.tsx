'use client';

import { useEffect, useRef, type ReactNode } from 'react';
import { GoogleMap, InfoWindowF, MarkerF, PolylineF } from '@react-google-maps/api';
import { Box, CircularProgress } from '@mui/material';
import { useGoogleMapsLoader } from '@/hooks/useGoogleMapsLoader';
import { MAP_DEFAULT_CENTER, MAP_DEFAULT_ZOOM, MAP_TRIP_OPTIONS } from '@/constants/maps';
import type { MapPosition } from '@/lib/maps';
import {
  getGoogleMapFrameSx,
  getGoogleMapLoadingSx,
  getGoogleMapContainerStyle,
  GOOGLE_MAP_LOADING_INDICATOR_SIZE,
} from '@/styles/presets/map-controls';

const CAMERA_ZOOM_OUT_DURATION = 1200;
const CAMERA_ZOOM_IN_DURATION = 1500;
const CAMERA_DIRECT_DURATION = 1400;
const CAMERA_BOUNDS_PADDING = 56;

export interface GoogleMapMarker {
  id: string | number;
  position: MapPosition;
  title?: string;
  label?: string;
  draggable?: boolean;
  visible?: boolean;
}

interface CameraState {
  center: MapPosition;
  zoom: number;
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

function mercatorY(latitude: number): number {
  const clampedLatitude = Math.max(-85.05112878, Math.min(85.05112878, latitude));
  const sinLatitude = Math.sin((clampedLatitude * Math.PI) / 180);
  return 0.5 - Math.log((1 + sinLatitude) / (1 - sinLatitude)) / (4 * Math.PI);
}

/** Calculates a zoom level that keeps two coordinates inside the visible map area. */
function getPairFitZoom(
  first: MapPosition,
  second: MapPosition,
  map: google.maps.Map,
): number {
  const width = Math.max(map.getDiv().clientWidth - CAMERA_BOUNDS_PADDING * 2, 1);
  const height = Math.max(map.getDiv().clientHeight - CAMERA_BOUNDS_PADDING * 2, 1);
  const longitudeDelta = Math.abs(((second.lng - first.lng + 540) % 360) - 180) / 360;
  const latitudeDelta = Math.abs(mercatorY(first.lat) - mercatorY(second.lat));
  const zoomForWidth =
    longitudeDelta > 0 ? Math.log2(width / (256 * longitudeDelta)) : 21;
  const zoomForHeight =
    latitudeDelta > 0 ? Math.log2(height / (256 * latitudeDelta)) : 21;

  return Math.max(0, Math.min(zoomForWidth, zoomForHeight));
}

function getDistanceKm(first: MapPosition, second: MapPosition): number {
  const toRadians = (degrees: number) => (degrees * Math.PI) / 180;
  const latitudeDelta = toRadians(second.lat - first.lat);
  const longitudeDelta = toRadians(second.lng - first.lng);
  const firstLatitude = toRadians(first.lat);
  const secondLatitude = toRadians(second.lat);
  const haversine =
    Math.sin(latitudeDelta / 2) ** 2 +
    Math.cos(firstLatitude) * Math.cos(secondLatitude) * Math.sin(longitudeDelta / 2) ** 2;

  return 6371 * 2 * Math.atan2(Math.sqrt(haversine), Math.sqrt(1 - haversine));
}

/** Keep nearby transitions unchanged and progressively lengthen long-distance moves. */
function getDistanceBasedDuration(
  baseDuration: number,
  distanceKm: number,
  zoomDelta: number,
): number {
  const distanceFactor = Math.min(Math.max((distanceKm - 100) / 2500, 0), 2);
  const zoomFactor = Math.max(zoomDelta - 3, 0) * 0.12;
  const multiplier = 1 + Math.min(distanceFactor * 0.9 + zoomFactor, 1.1);

  return Math.min(Math.round(baseDuration * multiplier), 3200);
}

function interpolatePosition(
  from: MapPosition,
  to: MapPosition,
  progress: number,
): MapPosition {
  const longitudeDelta = ((to.lng - from.lng + 540) % 360) - 180;
  const longitude = from.lng + longitudeDelta * progress;

  return {
    lat: from.lat + (to.lat - from.lat) * progress,
    lng: ((longitude + 540) % 360) - 180,
  };
}

/** Shared renderer. Feature-specific components own controls and state; this component
 * owns SDK loading, map layout, markers, paths and map events. */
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
  const previousFocusMarkerIdRef = useRef<string | number | null>(null);
  const centerLat = center.lat;
  const centerLng = center.lng;

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !fitBounds || markers.length === 0) return;
    if (markers.length === 1) {
      map.setCenter(markers[0].position);
      map.setZoom(zoom);
      return;
    }
    const bounds = new google.maps.LatLngBounds();
    markers.forEach((marker) => bounds.extend(marker.position));
    map.fitBounds(bounds);
  }, [fitBounds, fitBoundsTrigger, markers, zoom]);

  useEffect(() => {
    if (!mapRef.current || fitBounds) return;
    mapRef.current.setCenter({ lat: centerLat, lng: centerLng });
  }, [centerLat, centerLng, fitBounds]);

  useEffect(() => {
    const map = mapRef.current;
    if (focusMarkerId == null) {
      previousFocusMarkerIdRef.current = null;
      return;
    }
    if (!map) return;

    const targetMarker = markers.find((item) => item.id === focusMarkerId);
    if (!targetMarker) return;

    const previousFocusMarkerId = previousFocusMarkerIdRef.current;
    previousFocusMarkerIdRef.current = focusMarkerId;

    const previousMarker =
      previousFocusMarkerId == null
        ? undefined
        : markers.find((item) => item.id === previousFocusMarkerId);
    const currentCenter = map.getCenter()?.toJSON() ?? center;
    const currentZoom = map.getZoom() ?? zoom;
    const targetZoom = focusZoom ?? zoom;
    let animationFrame = 0;
    let cancelled = false;

    const animateCamera = (
      from: CameraState,
      to: CameraState,
      duration: number,
      onComplete?: () => void,
    ) => {
      const startedAt = performance.now();

      const animate = (now: number) => {
        if (cancelled) return;

        const linearProgress = Math.min((now - startedAt) / duration, 1);
        // Ease-in-out cubic: gradual acceleration and deceleration, avoiding the
        // abrupt initial movement of the previous ease-out-only curve.
        const easedProgress =
          linearProgress < 0.5
            ? 4 * linearProgress * linearProgress * linearProgress
            : 1 - Math.pow(-2 * linearProgress + 2, 3) / 2;

        map.moveCamera({
          center: interpolatePosition(from.center, to.center, easedProgress),
          zoom: from.zoom + (to.zoom - from.zoom) * easedProgress,
        });

        if (linearProgress < 1) {
          animationFrame = requestAnimationFrame(animate);
        } else {
          animationFrame = 0;
          onComplete?.();
        }
      };

      animationFrame = requestAnimationFrame(animate);
    };

    if (previousMarker && previousMarker.id !== targetMarker.id) {
      const bounds = new google.maps.LatLngBounds();
      bounds.extend(previousMarker.position);
      bounds.extend(targetMarker.position);

      const overviewCenter = bounds.getCenter().toJSON();
      const fitZoom = getPairFitZoom(previousMarker.position, targetMarker.position, map);
      // Always create a visible zoom-out phase, even when both points already fit on screen.
      const overviewZoom = Math.max(0, Math.min(currentZoom - 1.5, fitZoom));
      const distanceKm = getDistanceKm(previousMarker.position, targetMarker.position);
      const zoomOutDuration = getDistanceBasedDuration(
        CAMERA_ZOOM_OUT_DURATION,
        distanceKm,
        currentZoom - overviewZoom,
      );
      const zoomInDuration = getDistanceBasedDuration(
        CAMERA_ZOOM_IN_DURATION,
        distanceKm,
        targetZoom - overviewZoom,
      );

      animateCamera(
        { center: currentCenter, zoom: currentZoom },
        { center: overviewCenter, zoom: overviewZoom },
        zoomOutDuration,
        () => {
          animateCamera(
            { center: overviewCenter, zoom: overviewZoom },
            { center: targetMarker.position, zoom: targetZoom },
            zoomInDuration,
          );
        },
      );
    } else {
      // The first point selection from the all-points overview has no previous point.
      animateCamera(
        { center: currentCenter, zoom: currentZoom },
        { center: targetMarker.position, zoom: targetZoom },
        CAMERA_DIRECT_DURATION,
      );
    }

    return () => {
      cancelled = true;
      if (animationFrame) cancelAnimationFrame(animationFrame);
    };
  }, [center, focusMarkerId, focusZoom, markers, zoom]);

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
          onLoad?.(map);
          if (fitBounds && markers.length > 0) {
            if (markers.length === 1) {
              map.setCenter(markers[0].position);
              map.setZoom(zoom);
            } else {
              const bounds = new google.maps.LatLngBounds();
              markers.forEach((marker) => bounds.extend(marker.position));
              map.fitBounds(bounds);
            }
          }
          if (focusMarkerId != null) {
            const marker = markers.find((item) => item.id === focusMarkerId);
            if (marker) {
              map.panTo(marker.position);
              map.setZoom(focusZoom ?? zoom);
              previousFocusMarkerIdRef.current = focusMarkerId;
            }
          }
        }}
        onUnmount={() => {
          mapRef.current = null;
          previousFocusMarkerIdRef.current = null;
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
