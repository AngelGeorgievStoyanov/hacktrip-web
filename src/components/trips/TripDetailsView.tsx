'use client';

import { useEffect, useRef, useState } from 'react';
import type { CommentTarget } from '@/api/comments';
import { TripDaysNav } from '@/components/trips/TripDaysNav';
import { TripDetails } from '@/components/trips/TripDetails';
import { TripMapSection } from '@/components/trips/TripMapSection';
import { PointsSection } from '@/components/trips/PointsSection';
import { DayImagesGallery } from '@/components/trips/DayImagesGallery';
import { CommentsSection } from '@/components/comments/CommentsSection';
import { Box } from '@mui/material';
import styles from './TripDetailsView.module.css';
import { buildTripUrl } from '@/lib/tripUrl';
import { toMapPosition } from '@/lib/maps';
import { tripRepresentativeImage } from '@/lib/images/representative';
import { useTripGroup } from '@/hooks/useTripGroup';
import { TripGroupSocialActions } from '@/components/social/TripGroupSocialActions';
import { getTripDetailsStickyHeaderSx } from '@/styles/presets/trip-details';
import type { TripGroupResponse } from '@/types';

interface TripDetailsViewProps {
  trip: TripGroupResponse;
  initialDayNumber: number;
}

/**
 * Trip Details view owns the active day in client state.
 * The group is fetched once (`GET /trips/:tripGroupId`); switching days swaps the
 * already-loaded day without a new API request, while `TripGroup.social` stays the
 * single source for Trip Like / Favorite / Report and comments stay day-level.
 */
export function TripDetailsView({ trip, initialDayNumber }: TripDetailsViewProps) {
  // The server render is anonymous, so the authenticated read is what restores the
  // viewer's own like / favorite / report state after a reload.
  const { data: tripGroup } = useTripGroup(trip);
  const [activeDayNumber, setActiveDayNumber] = useState(initialDayNumber);
  const [selectedPointIndex, setSelectedPointIndex] = useState(-1);
  const [lastSelectedPointIndex, setLastSelectedPointIndex] = useState(-1);
  const [retainPointCard, setRetainPointCard] = useState(false);
  const mapColumnRef = useRef<HTMLDivElement | null>(null);
  const pointInfoRef = useRef<HTMLDivElement | null>(null);
  const [tripCommentTarget, setTripCommentTarget] = useState<CommentTarget | null>(null);
  const [pointCommentTarget, setPointCommentTarget] = useState<CommentTarget | null>(null);
  const [tripGroupCommentsOpen, setTripGroupCommentsOpen] = useState(false);

  // The server resolves `?day=N` once per navigation; adopt it so the view opens
  // on the requested day without extra requests. Client day switches below own
  // `activeDayNumber`, so the global Trip Group social state is never remounted.
  useEffect(() => {
    setActiveDayNumber(initialDayNumber);
    setSelectedPointIndex(-1);
    setLastSelectedPointIndex(-1);
    setRetainPointCard(false);
  }, [initialDayNumber]);

  const group = tripGroup ?? trip;
  const day = group.days.find((current) => current.dayNumber === activeDayNumber) ?? group.days[0];

  const isTargetOpen = (activeTarget: CommentTarget | null, target: CommentTarget): boolean => {
    if (!activeTarget) {
      return false;
    }
    if (activeTarget.type === 'day' && target.type === 'day') {
      return (
        activeTarget.tripGroupId === target.tripGroupId && activeTarget.tripId === target.tripId
      );
    }
    if (activeTarget.type === 'point' && target.type === 'point') {
      return activeTarget.pointId === target.pointId;
    }
    if (activeTarget.type === 'image' && target.type === 'image') {
      return activeTarget.imageId === target.imageId;
    }
    return false;
  };

  const toggleTripComments = (target: CommentTarget): void => {
    setTripCommentTarget((previous) => (isTargetOpen(previous, target) ? null : target));
  };

  const togglePointComments = (target: CommentTarget): void => {
    setPointCommentTarget((previous) => (isTargetOpen(previous, target) ? null : target));
  };

  const commentCountForTarget = (target: CommentTarget): number => {
    switch (target.type) {
      case 'day':
        return day.social.comments.count;
      case 'point': {
        const point = day.points.find((current) => current.id === target.pointId);
        return point?.social.comments.count ?? 0;
      }
      case 'image': {
        const image = [...day.images, ...day.points.flatMap((current) => current.images)].find(
          (current) => current.id === target.imageId,
        );
        return image?.social.comments.count ?? 0;
      }
      default:
        return 0;
    }
  };

  async function handlePointChange(index: number): Promise<void> {
    const firstNavigablePointIndex = day.points.findIndex((point) => toMapPosition(point));
    const isReturningFromFirstPoint =
      selectedPointIndex === firstNavigablePointIndex && index === -1;
    const mapColumn = mapColumnRef.current;
    const pointInfo = pointInfoRef.current;
    const mapRect = mapColumn?.getBoundingClientRect();
    const pointRect = pointInfo?.getBoundingClientRect();
    const isStackedBelowMap =
      !!mapRect && !!pointRect && pointRect.top >= mapRect.bottom - 1;
    const scrollDistance =
      isReturningFromFirstPoint && isStackedBelowMap && mapRect && pointRect
        ? Math.max(0, Math.round(pointRect.bottom - mapRect.bottom))
        : 0;

    if (scrollDistance > 0) {
      // Keep the point card mounted until its full vertical footprint has been
      // compensated by scrolling; only then let the layout collapse.
      setRetainPointCard(true);
      setSelectedPointIndex(-1);
      setPointCommentTarget(null);
      await new Promise<void>((resolve) => {
        let finished = false;
        const finish = (): void => {
          if (finished) return;
          finished = true;
          window.removeEventListener('scrollend', finish);
          window.clearTimeout(fallback);
          resolve();
        };
        const fallback = window.setTimeout(finish, 1600);
        window.addEventListener('scrollend', finish, { once: true });
        window.scrollBy({ top: scrollDistance, behavior: 'smooth' });
      });

      setRetainPointCard(false);
      return;
    }

    setSelectedPointIndex(index);
    if (index >= 0) setLastSelectedPointIndex(index);
    setRetainPointCard(false);
    setPointCommentTarget(null);
  }

  function handleSelectDay(dayNumber: number): void {
    setActiveDayNumber(dayNumber);
    setSelectedPointIndex(-1);
    setLastSelectedPointIndex(-1);
    setRetainPointCard(false);
    setTripCommentTarget(null);
    setPointCommentTarget(null);
    setTripGroupCommentsOpen(false);
    window.history.replaceState(null, '', buildTripUrl(group.id, dayNumber));
  }

  return (
    <>
      <Box
        data-trip-sticky-header="true"
        sx={{ ...getTripDetailsStickyHeaderSx(), pointerEvents: 'none' }}
      >
        <Box sx={{ pointerEvents: 'auto' }}>
          <TripDaysNav
            tripGroupId={group.id}
            days={group.days.map((current) => current.dayNumber)}
            selectedDay={day.dayNumber}
            onSelect={handleSelectDay}
          />
        </Box>
        <TripGroupSocialActions
          tripGroupId={group.id}
          social={group.social}
          shareTitle={day.title ?? day.destination ?? 'Trip'}
          shareText={day.description ?? undefined}
          shareDayNumber={day.dayNumber}
          open={tripGroupCommentsOpen}
          onToggle={() => setTripGroupCommentsOpen((previous) => !previous)}
        />
      </Box>

      <Box className={styles.tripDetailsPageLayout}>
        {/* First row: trip information and images. Container queries stack all sections
            when the available content width cannot comfortably fit both rows. */}
        <Box className={styles.tripDetailsPrimaryRow}>
          <Box className={styles.tripDetailsInfo}>
            <TripDetails
              tripGroup={group}
              day={day}
              tripCommentTarget={tripCommentTarget}
              toggleTripComments={toggleTripComments}
              onDayDeleted={(updatedTripGroup) => {
                const nextDay = updatedTripGroup.days[0];
                if (nextDay) {
                  handleSelectDay(nextDay.dayNumber);
                }
              }}
            />
          </Box>

          <Box className={styles.tripDetailsImages}>
            <DayImagesGallery
              key={day.dayNumber}
              day={day}
              tripCommentTarget={tripCommentTarget}
              toggleTripComments={toggleTripComments}
              tripCoverImage={tripRepresentativeImage(group)}
            />
          </Box>
        </Box>

        {/* Trip Group and day/image comments stay after the first row. */}
        {tripGroupCommentsOpen ? (
          <Box className={styles.tripDetailsTripGroupComments}>
            <CommentsSection
              target={{ type: 'tripGroup', tripGroupId: group.id }}
              initialCommentsCount={group.social.comments.count}
              defaultFormOpen={group.social.comments.count === 0}
            />
          </Box>
        ) : null}

        {tripCommentTarget ? (
          <Box className={styles.tripDetailsDayComments}>
            <CommentsSection
              target={tripCommentTarget}
              initialCommentsCount={commentCountForTarget(tripCommentTarget)}
              defaultFormOpen={commentCountForTarget(tripCommentTarget) === 0}
            />
          </Box>
        ) : null}

        {/* Second row: map and selected point details. */}
        <Box className={styles.tripDetailsMapRow} data-trip-map-row="true">
          <Box ref={mapColumnRef} className={styles.tripDetailsMap} data-trip-map-column="true">
            <TripMapSection
              key={`day-map-${day.id}`}
              points={day.points}
              dayPosition={
                day.lat != null && day.lng != null ? { lat: day.lat, lng: day.lng } : null
              }
              selectedPointIndex={selectedPointIndex}
              onPointChange={handlePointChange}
            />
          </Box>

          {day.points.length > 0 ? (
            <Box ref={pointInfoRef} className={styles.tripDetailsPointInfo}>
              <PointsSection
                points={day.points}
                selectedPointIndex={
                  selectedPointIndex >= 0 || retainPointCard
                    ? (selectedPointIndex >= 0 ? selectedPointIndex : lastSelectedPointIndex)
                    : -1
                }
                pointCommentTarget={pointCommentTarget}
                togglePointComments={togglePointComments}
              />
            </Box>
          ) : null}
        </Box>

        {/* Point comments remain at the bottom, after the point information. */}
        {pointCommentTarget ? (
          <Box className={styles.tripDetailsPointComments}>
            <CommentsSection
              target={pointCommentTarget}
              initialCommentsCount={commentCountForTarget(pointCommentTarget)}
              defaultFormOpen={commentCountForTarget(pointCommentTarget) === 0}
            />
          </Box>
        ) : null}
      </Box>
    </>
  );
}
