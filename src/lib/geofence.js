const { BadRequestError } = require('./errors');

const EARTH_RADIUS_METERS = 6371000;
const DEFAULT_RADIUS_METERS = 150;
const DEFAULT_MAX_ACCURACY_METERS = 50;
const DEFAULT_MAX_AGE_SECONDS = 30;

function positiveSetting(name, fallback, max) {
  const parsed = Number(process.env[name]);
  return Number.isFinite(parsed) && parsed > 0 && parsed <= max ? parsed : fallback;
}

function distanceMeters(lat1, lng1, lat2, lng2) {
  const rad = (v) => (v * Math.PI) / 180;
  const dLat = rad(lat2 - lat1);
  const dLng = rad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(rad(lat1)) * Math.cos(rad(lat2)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

/**
 * Enforce proximity for rider pickup/delivery actions.
 * Admin/dispatcher actions are intentionally not geofenced.
 * The client location is not cryptographic proof (mock GPS is possible), but
 * fresh, high-accuracy GPS plus server-side distance validation prevents
 * ordinary accidental/remote confirmations.
 */
function assertRiderAtShipmentLocation(shipment, location, locationType) {
  const prefix = locationType === 'pickup' ? 'pickup' : 'delivery';
  const targetLat = Number(shipment[`${prefix}_lat`]);
  const targetLng = Number(shipment[`${prefix}_lng`]);

  if (!Number.isFinite(targetLat) || !Number.isFinite(targetLng)) {
    throw new BadRequestError(
      `The shipment has no valid ${locationType} coordinates. Please contact Dispatch.`
    );
  }

  const lat = Number(location?.lat);
  const lng = Number(location?.lng);
  const accuracy = Number(location?.accuracy_m);
  const capturedAt = Date.parse(location?.location_timestamp || '');

  if (!Number.isFinite(lat) || lat < -90 || lat > 90 ||
      !Number.isFinite(lng) || lng < -180 || lng > 180) {
    throw new BadRequestError('A fresh GPS location is required to confirm this step.');
  }
  if (!Number.isFinite(accuracy) || accuracy < 0) {
    throw new BadRequestError('GPS accuracy is unavailable. Please enable precise location and try again.');
  }

  const maxAccuracy = positiveSetting('RIDER_GEOFENCE_MAX_ACCURACY_METERS', DEFAULT_MAX_ACCURACY_METERS, 500);
  if (accuracy > maxAccuracy) {
    throw new BadRequestError(
      `GPS accuracy is too low (${Math.round(accuracy)}m). Move to an open area and retry.`
    );
  }

  if (!Number.isFinite(capturedAt)) {
    throw new BadRequestError('GPS timestamp is missing. Please refresh your location and try again.');
  }
  const ageSeconds = (Date.now() - capturedAt) / 1000;
  const maxAge = positiveSetting('RIDER_GEOFENCE_MAX_AGE_SECONDS', DEFAULT_MAX_AGE_SECONDS, 300);
  if (ageSeconds < -5 || ageSeconds > maxAge) {
    throw new BadRequestError('Your GPS location is outdated. Refresh your location and try again.');
  }

  const radius = positiveSetting('RIDER_GEOFENCE_RADIUS_METERS', DEFAULT_RADIUS_METERS, 1000);
  const distance = distanceMeters(lat, lng, targetLat, targetLng);

  // Account for the reported GPS uncertainty: the full accuracy circle must
  // fit within the configured geofence, not merely its center point.
  if (distance + accuracy > radius) {
    const remaining = Math.max(0, Math.round(distance - radius));
    throw new BadRequestError(
      distance > radius
        ? `You are approximately ${Math.round(distance)}m from the ${locationType} location. Move within ${radius}m to continue.`
        : `Your GPS accuracy (${Math.round(accuracy)}m) is not precise enough to confirm here. Move closer to the ${locationType} point and retry.`,
      { distance_meters: Math.round(distance), allowed_radius_meters: radius, accuracy_meters: Math.round(accuracy), remaining_meters: remaining }
    );
  }

  return { distance_meters: Math.round(distance), accuracy_meters: Math.round(accuracy), radius_meters: radius };
}

module.exports = { assertRiderAtShipmentLocation, distanceMeters };
