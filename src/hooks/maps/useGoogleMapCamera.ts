'use client';

import { useEffect, useRef, type MutableRefObject } from 'react';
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

type CameraMode = 'initial' | 'overview' | 'point';
type AnimationRef = MutableRefObject<number | null>;
type ModeRef = MutableRefObject<CameraMode>;
type MarkerIdRef = MutableRefObject<string | number | null>;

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

function cancelCameraAnimation(animationRef: AnimationRef): void {
  if (animationRef.current === null) return;
  cancelAnimationFrame(animationRef.current);
  animationRef.current = null;
}

function animateCamera(
  map: google.maps.Map,
  animationRef: AnimationRef,
  from: CameraState,
  to: CameraState,
  duration: number,
  onComplete?: () => void,
): void {
  const startedAt = performance.now();

  const frame = (now: number) => {
    const progress = Math.min((now - startedAt) / duration, 1);
    const eased = progress < 0.5
      ? 4 * progress ** 3
      : 1 - Math.pow(-2 * progress + 2, 3) / 2;

    map.moveCamera(interpolateCamera(from, to, eased));

    if (progress < 1) {
      animationRef.current = requestAnimationFrame(frame);
      return;
    }

    animationRef.current = null;
    onComplete?.();
  };

  animationRef.current = requestAnimationFrame(frame);
}

function showOverview(
  map: google.maps.Map,
  markers: CameraMarker[],
  current: CameraState,
  modeRef: ModeRef,
  markerIdRef: MarkerIdRef,
  animationRef: AnimationRef,
): void {
  const isInitialView = modeRef.current === 'initial';
  const positions = markers
    .filter((marker) => marker.visible !== false)
    .map((marker) => marker.position);
  const overview = getFitCamera(positions, map);

  markerIdRef.current = null;
  modeRef.current = 'overview';
  if (!overview) return;

  if (isInitialView) {
    map.moveCamera(overview);
    return;
  }

  const distance = Math.max(
    0,
    ...positions.map((position) => getDistanceKm(current.center, position)),
  );

  animateCamera(
    map,
    animationRef,
    current,
    overview,
    getDuration(
      MAP_CAMERA_ANIMATION.directDuration,
      distance,
      current.zoom - overview.zoom,
    ),
  );
}

function animateBetweenPoints(
  map: google.maps.Map,
  from: MapPosition,
  to: MapPosition,
  current: CameraState,
  targetCamera: CameraState,
  animationRef: AnimationRef,
): void {
  const overview = getFitCamera([from, to], map);
  if (!overview) return;

  const overviewCamera = {
    center: overview.center,
    zoom: Math.max(
      0,
      Math.min(current.zoom - MAP_CAMERA_ANIMATION.transitionZoomOut, overview.zoom),
    ),
  };
  const distance = getDistanceKm(from, to);

  animateCamera(
    map,
    animationRef,
    current,
    overviewCamera,
    getDuration(
      MAP_CAMERA_ANIMATION.zoomOutDuration,
      distance,
      current.zoom - overviewCamera.zoom,
    ),
    () => animateCamera(
      map,
      animationRef,
      overviewCamera,
      targetCamera,
      getDuration(
        MAP_CAMERA_ANIMATION.zoomInDuration,
        distance,
        targetCamera.zoom - overviewCamera.zoom,
      ),
    ),
  );
}

function focusPoint(
  map: google.maps.Map,
  markers: CameraMarker[],
  targetId: string | number,
  current: CameraState,
  targetZoom: number,
  modeRef: ModeRef,
  markerIdRef: MarkerIdRef,
  animationRef: AnimationRef,
): void {
  const target = markers.find((marker) => marker.id === targetId);
  if (!target) return;

  const targetCamera = { center: target.position, zoom: targetZoom };
  const previousMarker = markers.find((marker) => marker.id === markerIdRef.current);

  if (modeRef.current === 'point' && previousMarker && previousMarker.id !== target.id) {
    animateBetweenPoints(
      map,
      previousMarker.position,
      target.position,
      current,
      targetCamera,
      animationRef,
    );
  } else {
    const distance = getDistanceKm(current.center, target.position);
    animateCamera(
      map,
      animationRef,
      current,
      targetCamera,
      getDuration(
        MAP_CAMERA_ANIMATION.directDuration,
        distance,
        current.zoom - targetCamera.zoom,
      ),
    );
  }

  modeRef.current = 'point';
  markerIdRef.current = target.id;
}

function resetCameraMode(modeRef: ModeRef, markerIdRef: MarkerIdRef): void {
  modeRef.current = 'initial';
  markerIdRef.current = null;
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
  const previousModeRef = useRef<CameraMode>('initial');
  const previousMarkerIdRef = useRef<string | number | null>(null);
  const animationRef = useRef<number | null>(null);

  useEffect(() => {
    if (!map || !ready) return;

    cancelCameraAnimation(animationRef);

    const current: CameraState = {
      center: map.getCenter()?.toJSON() ?? center,
      zoom: map.getZoom() ?? zoom,
    };

    if (fitBounds) {
      showOverview(map, markers, current, previousModeRef, previousMarkerIdRef, animationRef);
    } else if (focusMarkerId != null) {
      focusPoint(
        map,
        markers,
        focusMarkerId,
        current,
        focusZoom ?? zoom,
        previousModeRef,
        previousMarkerIdRef,
        animationRef,
      );
    } else {
      resetCameraMode(previousModeRef, previousMarkerIdRef);
    }

    return () => cancelCameraAnimation(animationRef);
  }, [center, fitBounds, fitBoundsTrigger, focusMarkerId, focusZoom, map, markers, ready, zoom]);
}
