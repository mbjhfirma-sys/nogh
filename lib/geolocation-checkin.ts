export type GeoPoint = { lat: number; lng: number };
export type CheckinCandidate = { projectId: number; projectName: string; lat: number; lng: number };

const EARTH_RADIUS_METERS = 6371000;

/** Fixed, non-configurable arrival radius, per this project's YAGNI stance on new settings. */
export const ARRIVAL_RADIUS_METERS = 150;

export function distanceMeters(a: GeoPoint, b: GeoPoint): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const lat1 = toRad(a.lat);
  const lat2 = toRad(b.lat);

  const sinDLat = Math.sin(dLat / 2);
  const sinDLng = Math.sin(dLng / 2);
  const h = sinDLat * sinDLat + Math.cos(lat1) * Math.cos(lat2) * sinDLng * sinDLng;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(1 - h));
  return EARTH_RADIUS_METERS * c;
}

export function findArrivalMatch(position: GeoPoint, candidates: CheckinCandidate[]): { projectId: number; projectName: string } | null {
  let nearest: (CheckinCandidate & { distance: number }) | null = null;

  for (const candidate of candidates) {
    const distance = distanceMeters(position, candidate);
    if (distance <= ARRIVAL_RADIUS_METERS && (nearest === null || distance < nearest.distance)) {
      nearest = { ...candidate, distance };
    }
  }

  return nearest ? { projectId: nearest.projectId, projectName: nearest.projectName } : null;
}
