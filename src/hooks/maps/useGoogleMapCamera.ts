'use client';

import { useEffect, useRef } from 'react';
import { MAP_CAMERA_ANIMATION } from '@/constants/maps/camera';
import type { MapPosition } from '@/lib/maps';

interface CameraMarker {
  id: string | number;
  position: MapPosition;
  visible?: boolean;
}

interface CameraState {
  center: MapPosition;
  zoom: number;
}

interface UseGoogleMapCameraOptions {
  map: google.maps.Map | null;
  ready: boolean;
  markers: CameraMarker[];
  fitBounds: boolean;
  fitBoundsTrigger?: string | number;
  focusMarkerId: string | number | null;
  center: MapPosition;
  zoom: number;
  focusZoom?: number;
}

function mercatorY(latitude: number): number {
  const clamped = Math.max(-85.05112878, Math.min(85.05112878, latitude));
  const sin = Math.sin((clamped * Math.PI) / 180);
  return 0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI);
}

function getFitCamera(positions: MapPosition[], map: google.maps.Map): CameraState | null {
  if (!positions.length) return null;
  const bounds = new google.maps.LatLngBounds();
  positions.forEach((position) => bounds.extend(position));

  const padding = MAP_CAMERA_ANIMATION.boundsPadding;
  const width = Math.max(map.getDiv().clientWidth - padding * 2, 1);
  const height = Math.max(map.getDiv().clientHeight - padding * 2, 1);
  const latitudes = positions.map((position) => mercatorY(position.lat));
  const longitudes = positions.map((position) => position.lng);
  const longitudeRange = Math.abs(Math.max(...longitudes) - Math.min(...longitudes));
  const longitudeSpan = Math.min(longitudeRange, 360 - longitudeRange) / 360;
  const latitudeSpan = Math.max(...latitudes) - Math.min(...latitudes);
  const zoomX = longitudeSpan ? Math.log2(width / (256 * longitudeSpan)) : 21;
  const zoomY = latitudeSpan ? Math.log2(height / (256 * latitudeSpan)) : 21;

  return {
    center: bounds.getCenter().toJSON(),
    zoom: Math.max(0, Math.min(zoomX, zoomY, 21)),
  };
}

function getDistanceKm(first: MapPosition, second: MapPosition): number {
  const radians = (degrees: number) => (degrees * Math.PI) / 180;
  const dLat = radians(second.lat - first.lat);
  const dLng = radians(second.lng - first.lng);
  const lat1 = radians(first.lat);
  const lat2 = radians(second.lat);
  const a = Math.sin(dLat / 2) ** 2 +
    Math.cos(lat1) * Math.cos(lat2) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function interpolateCamera(from: CameraState, to: CameraState, progress: number): CameraState {
  const longitudeDelta = ((to.center.lng - from.center.lng + 540) % 360) - 180;
  const longitude = from.center.lng + longitudeDelta * progress;
  return {
    center: {
      lat: from.center.lat + (to.center.lat - from.center.lat) * progress,
      lng: ((longitude + 540) % 360) - 180,
    },
    zoom: from.zoom + (to.zoom - from.zoom) * progress,
  };
}

function getDuration(base: number, distanceKm: number, zoomDelta: number): number {
  const distanceExtra = Math.min(
    distanceKm * MAP_CAMERA_ANIMATION.distanceDurationPerKm,
    MAP_CAMERA_ANIMATION.maxDistanceDuration,
  );
  const zoomExtra = Math.abs(zoomDelta) * MAP_CAMERA_ANIMATION.zoomDurationPerLevel;
  return Math.min(base + distanceExtra + zoomExtra, MAP_CAMERA_ANIMATION.maxDuration);
}

export function useGoogleMapCamera({
  map,
  ready,
  markers,
  fitBounds,
  fitBoundsTrigger,
  focusMarkerId,
  center,
  zoom,
  focusZoom,
}: UseGoogleMapCameraOptions): void {
  const previousModeRef = useRef<'initial' | 'overview' | 'point'>('initial');
  const previousMarkerIdRef = useRef<string | number | null>(null);
  const animationRef = useRef<number | null>(null);

  useEffect(() => {
    if (!map || !ready) return;
    if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);

    const current: CameraState = {
      center: map.getCenter()?.toJSON() ?? center,
      zoom: map.getZoom() ?? zoom,
    };

    const animate = (
      from: CameraState,
      to: CameraState,
      duration: number,
      onComplete?: () => void,
    ) => {
      const startedAt = performance.now();
      const frame = (now: number) => {
        const progress = Math.min((now - startedAt) / duration, 1);
        const eased = progress < 0.5
          ? 4 * progress ** 3
          : 1 - Math.pow(-2 * progress + 2, 3) / 2;
        map.moveCamera(interpolateCamera(from, to, eased));
        if (progress < 1) {
          animationRef.current = requestAnimationFrame(frame);
        } else {
          animationRef.current = null;
          onComplete?.();
        }
      };
      animationRef.current = requestAnimationFrame(frame);
    };

    if (fitBounds) {
      const positions = markers
        .filter((marker) => marker.visible !== false)
        .map((marker) => marker.position);
      const overview = getFitCamera(positions, map);
      previousMarkerIdRef.current = null;
      if (overview) {
        if (previousModeRef.current === 'initial') {
          map.moveCamera(overview);
        } else {
          const distance = Math.max(0, ...positions.map((position) => getDistanceKm(current.center, position)));
          animate(
            current,
            overview,
            getDuration(MAP_CAMERA_ANIMATION.directDuration, distance, current.zoom - overview.zoom),
          );
        }
      }
      previousModeRef.current = 'overview';
    } else if (focusMarkerId != null) {
      const target = markers.find((marker) => marker.id === focusMarkerId);
      if (target) {
        const targetCamera = { center: target.position, zoom: focusZoom ?? zoom };
        const previousMarker = markers.find((marker) => marker.id === previousMarkerIdRef.current);

        if (previousModeRef.current === 'point' && previousMarker && previousMarker.id !== target.id) {
          const overview = getFitCamera([previousMarker.position, target.position], map);
          if (overview) {
            const overviewCamera = {
              center: overview.center,
              zoom: Math.max(0, Math.min(current.zoom - MAP_CAMERA_ANIMATION.transitionZoomOut, overview.zoom)),
            };
            const distance = getDistanceKm(previousMarker.position, target.position);
            animate(
              current,
              overviewCamera,
              getDuration(MAP_CAMERA_ANIMATION.zoomOutDuration, distance, current.zoom - overviewCamera.zoom),
              () => animate(
                overviewCamera,
                targetCamera,
                getDuration(MAP_CAMERA_ANIMATION.zoomInDuration, distance, targetCamera.zoom - overviewCamera.zoom),
              ),
            );
          }
        } else {
          const distance = getDistanceKm(current.center, target.position);
          animate(
            current,
            targetCamera,
            getDuration(MAP_CAMERA_ANIMATION.directDuration, distance, current.zoom - targetCamera.zoom),
          );
        }

        previousModeRef.current = 'point';
        previousMarkerIdRef.current = target.id;
      }
    } else {
      previousModeRef.current = 'initial';
      previousMarkerIdRef.current = null;
    }

    return () => {
      if (animationRef.current !== null) cancelAnimationFrame(animationRef.current);
    };
  }, [center, fitBounds, fitBoundsTrigger, focusMarkerId, focusZoom, map, markers, ready, zoom]);
}
