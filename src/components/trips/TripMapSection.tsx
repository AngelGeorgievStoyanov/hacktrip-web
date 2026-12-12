'use client';

import { useCallback, useEffect, useMemo, useRef } from 'react';
import { Button, Card, MobileStepper, useMediaQuery, useTheme } from '@mui/material';
import { GoogleMapView, type GoogleMapMarker } from '@/components/maps/GoogleMapView';
import { toMapPosition, type MapPosition } from '@/lib/maps';
import {
  MAP_DEFAULT_CENTER,
  MAP_DEFAULT_ZOOM,
  MAP_TRIP_HEIGHT,
  MAP_TRIP_OPTIONS,
  MAP_TRIP_WIDTH,
} from '@/constants/maps';
import { BREAKPOINTS, maxWidthQuery } from '@/constants/ui';
import type { TripPoint } from '@/types';
import { TripNextIcon, TripPreviousIcon } from '@/constants/icons';
import {
  TRIP_MAP_SECTION_CARD_SX,
  TRIP_MAP_SECTION_STEPPER_SX,
} from '@/styles/presets/map-controls';

interface TripMapSectionProps {
  points: TripPoint[];
  /** Fallback coordinates for the selected trip day when no points have coordinates. */
  dayPosition: MapPosition | null;
  /** -1 means all-points overview; otherwise this is the index in the original points array. */
  selectedPointIndex: number;
  onPointChange: (index: number) => void;
}

export function TripMapSection({
  points,
  dayPosition,
  selectedPointIndex,
  onPointChange,
}: TripMapSectionProps) {
  const theme = useTheme();
  const selectedPoint = selectedPointIndex >= 0 ? points[selectedPointIndex] : undefined;
  const focusPointId = selectedPoint && toMapPosition(selectedPoint) ? selectedPoint.id : null;
  const stepperRef = useRef<HTMLDivElement | null>(null);
  const previousPointIndex = useRef(selectedPointIndex);
  const isSmallScreen = useMediaQuery(maxWidthQuery(BREAKPOINTS.tripDetails));

  const markers = useMemo<GoogleMapMarker[]>(
    () =>
      points.flatMap((point, index) => {
        const position = toMapPosition(point);
        return position
          ? [{ id: point.id, title: point.name, label: String(index + 1), position }]
          : [];
      }),
    [points],
  );
  const path = useMemo<MapPosition[]>(() => markers.map((marker) => marker.position), [markers]);
  const navigablePointIndexes = useMemo(
    () => points.flatMap((point, index) => (toMapPosition(point) ? [index] : [])),
    [points],
  );
  const currentNavigableIndex = navigablePointIndexes.indexOf(selectedPointIndex);
  const isOverview = currentNavigableIndex < 0;
  const showingPointMarkers = markers.length > 0;
  const mapMarkers = showingPointMarkers
    ? markers
    : dayPosition
      ? [{ id: 'day-location', title: 'Trip day', position: dayPosition }]
      : [];
  const hasNext = isOverview
    ? navigablePointIndexes.length > 0
    : currentNavigableIndex < navigablePointIndexes.length - 1;
  const hasPrev = !isOverview;

  const handleMarkerSelect = useCallback(
    (marker: GoogleMapMarker | null) => {
      if (!marker) return;
      const index = points.findIndex((point) => point.id === Number(marker.id));
      if (index >= 0) onPointChange(index);
    },
    [points, onPointChange],
  );

  const scrollToStepper = useCallback(
    (willCollapsePointDetails = false) =>
      new Promise<void>((resolve) => {
        const stepper = stepperRef.current;
        if (!stepper) {
          resolve();
          return;
        }

        // The sticky header includes both day navigation and social actions.
        // Keep the point details mounted until this scroll finishes, so the page
        // does not lose its height halfway through the smooth scroll.
        const stickyHeader = document.querySelector('[data-trip-sticky-header="true"]');
        const stickyBottom =
          stickyHeader instanceof HTMLElement ? stickyHeader.getBoundingClientRect().bottom : 0;
        const expectedTop = Math.round(stickyBottom + 10);
        const actualTop = Math.round(stepper.getBoundingClientRect().top);
        if (Math.abs(actualTop - expectedTop) <= 2) {
          resolve();
          return;
        }

        // The selected point panel is removed after this scroll. On a short
        // viewport, scrolling the stepper all the way to the sticky header can
        // exceed the page's new maximum scroll position once that panel collapses.
        // Cap the target to the scroll range that will remain after the collapse.
        const mapRow = stepper.closest<HTMLElement>('[data-trip-map-row]');
        const mapColumn = mapRow?.querySelector<HTMLElement>('[data-trip-map-column]');
        const removedHeight = Math.max(
          0,
          (mapRow?.getBoundingClientRect().height ?? 0) -
            (mapColumn?.getBoundingClientRect().height ?? 0),
        );
        const maxScroll = Math.max(
          0,
          document.documentElement.scrollHeight -
            window.innerHeight -
            (willCollapsePointDetails ? removedHeight : 0),
        );
        const targetY = Math.min(
          Math.max(window.scrollY + actualTop - expectedTop, 0),
          maxScroll,
        );

        let fallbackTimer: number | undefined;
        let stableFrames = 0;
        let previousScrollY = window.scrollY;
        let animationFrame = 0;
        const checkScroll = () => {
          if (Math.abs(window.scrollY - previousScrollY) <= 1) {
            stableFrames += 1;
          } else {
            stableFrames = 0;
          }
          previousScrollY = window.scrollY;
          if (stableFrames >= 4) {
            finish();
            return;
          }
          animationFrame = window.requestAnimationFrame(checkScroll);
        };
        const finish = () => {
          document.removeEventListener('scrollend', finish);
          if (fallbackTimer !== undefined) window.clearTimeout(fallbackTimer);
          if (animationFrame) window.cancelAnimationFrame(animationFrame);
          resolve();
        };

        document.addEventListener('scrollend', finish, { once: true });
        fallbackTimer = window.setTimeout(finish, 2500);
        window.scrollTo({ top: targetY, behavior: 'smooth' });
        animationFrame = window.requestAnimationFrame(checkScroll);
      }),
    [],
  );

  const handlePointChange = useCallback(
    (index: number) => {
      // On mobile, scroll back while the selected point still occupies its
      // space. Only then switch to overview and let the point details unmount.
      if (index === -1 && selectedPointIndex >= 0 && isSmallScreen) {
        void scrollToStepper(true).then(() => onPointChange(index));
        return;
      }
      onPointChange(index);
    },
    [isSmallScreen, onPointChange, scrollToStepper, selectedPointIndex],
  );

  useEffect(() => {
    const previous = previousPointIndex.current;
    previousPointIndex.current = selectedPointIndex;
    if (previous === selectedPointIndex || !isSmallScreen || selectedPointIndex < 0) return;
    void scrollToStepper();
  }, [isSmallScreen, scrollToStepper, selectedPointIndex]);

  return (
    <Card sx={TRIP_MAP_SECTION_CARD_SX}>
      {markers.length > 1 ? (
        <MobileStepper
          ref={stepperRef}
          variant="progress"
          steps={navigablePointIndexes.length + 1}
          position="static"
          activeStep={isOverview ? 0 : currentNavigableIndex + 1}
          sx={TRIP_MAP_SECTION_STEPPER_SX}
          nextButton={
            <Button
              size="small"
              onClick={() =>
                handlePointChange(navigablePointIndexes[isOverview ? 0 : currentNavigableIndex + 1])
              }
              disabled={!hasNext}
            >
              Next
              {theme.direction === 'rtl' ? (
                <TripPreviousIcon fontSize="inherit" />
              ) : (
                <TripNextIcon fontSize="inherit" />
              )}
            </Button>
          }
          backButton={
            <Button
              size="small"
              onClick={() =>
                handlePointChange(
                  currentNavigableIndex <= 0
                    ? -1
                    : navigablePointIndexes[currentNavigableIndex - 1],
                )
              }
              disabled={!hasPrev}
            >
              {theme.direction === 'rtl' ? (
                <TripNextIcon fontSize="inherit" />
              ) : (
                <TripPreviousIcon fontSize="inherit" />
              )}
              Back
            </Button>
          }
        />
      ) : null}
      <GoogleMapView
        markers={mapMarkers}
        path={showingPointMarkers ? path : []}
        center={showingPointMarkers ? MAP_DEFAULT_CENTER : (dayPosition ?? MAP_DEFAULT_CENTER)}
        height={MAP_TRIP_HEIGHT}
        maxWidth={MAP_TRIP_WIDTH}
        options={MAP_TRIP_OPTIONS as google.maps.MapOptions}
        // Fit the full route only in overview mode. Fallback day/Sofia maps have no route.
        fitBounds={showingPointMarkers && isOverview}
        fitBoundsTrigger={isOverview ? 'overview' : selectedPointIndex}
        focusMarkerId={showingPointMarkers ? focusPointId : null}
        focusZoom={MAP_DEFAULT_ZOOM}
        onMarkerSelect={showingPointMarkers ? handleMarkerSelect : undefined}
      />
    </Card>
  );
}
