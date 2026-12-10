/**
 * POST /api/rider/location
 *
 * Rider heartbeat used by the admin live-rider map. Shipment-specific trail
 * pings are recorded separately by POST /api/shipments/:id/track.
 */
const { query } = require('@/lib/db');
const { requireRole } = require('@/lib/auth');
const { riderLocationSchema } = require('@/lib/validation');
const { readJson } = require('@/lib/middleware');
const { ok } = require('@/lib/response');
const { withHandler } = require('@/lib/route-helpers');

exports.dynamic = 'force-dynamic';

exports.POST = withHandler(async (request) => {
  const user = await requireRole(request, ['rider']);
  const body = riderLocationSchema.parse(await readJson(request));

  const { rows } = await query(
    `UPDATE rider_profiles
        SET current_lat = $2,
            current_lng = $3,
            last_location_at = NOW()
      WHERE user_id = $1
      RETURNING current_lat AS lat, current_lng AS lng, last_location_at`,
    [user.id, body.lat, body.lng]
  );

  // A valid rider account should have a rider_profiles row. Avoid silently
  // reporting success if the profile is missing.
  if (!rows[0]) {
    const { NotFoundError } = require('@/lib/errors');
    throw new NotFoundError('Rider profile not found');
  }

  return ok({ ...rows[0], recorded_at: new Date().toISOString() });
});
