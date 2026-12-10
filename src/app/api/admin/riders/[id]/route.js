const { withTransaction, query } = require('@/lib/db');
const { readJson } = require('@/lib/middleware');
const { requireRole } = require('@/lib/auth');
const { updateRiderSchema } = require('@/lib/validation');
const { ok } = require('@/lib/response');
const { NotFoundError, ConflictError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');
const { logAudit } = require('@/lib/audit');

exports.dynamic = 'force-dynamic';

exports.PATCH = withHandler(async (request, { params }) => {
  const actor = await requireRole(request, ['admin', 'dispatcher']);
  const body = updateRiderSchema.parse(await readJson(request));

  const duplicateChecks = [];
  const duplicateValues = [];
  if (body.email) {
    duplicateValues.push(body.email);
    duplicateChecks.push(`email = $${duplicateValues.length}`);
  }
  if (body.phone) {
    duplicateValues.push(body.phone);
    duplicateChecks.push(`phone = $${duplicateValues.length}`);
  }
  if (duplicateChecks.length) {
    const { rows } = await query(
      `SELECT id FROM users WHERE id <> $${duplicateValues.length + 1}
        AND (${duplicateChecks.join(' OR ')}) LIMIT 1`,
      [...duplicateValues, params.id]
    );
    if (rows.length) throw new ConflictError('Another account already uses that email address or phone number.');
  }

  const result = await withTransaction(async (client) => {
    const userFields = ['full_name', 'email', 'phone'];
    const profileFields = ['vehicle_type', 'vehicle_plate', 'license_number', 'national_id'];
    const userValues = [];
    const userSets = [];
    const profileValues = [];
    const profileSets = [];

    for (const field of userFields) {
      if (body[field] !== undefined) {
        userValues.push(body[field]);
        userSets.push(`${field} = $${userValues.length}`);
      }
    }
    for (const field of profileFields) {
      if (body[field] !== undefined) {
        profileValues.push(body[field]);
        profileSets.push(`${field} = $${profileValues.length}`);
      }
    }

    if (userSets.length) {
      userValues.push(params.id);
      const updated = await client.query(
        `UPDATE users SET ${userSets.join(', ')}, updated_at = NOW()
          WHERE id = $${userValues.length} AND role = 'rider' AND deleted_at IS NULL
          RETURNING id`,
        userValues
      );
      if (!updated.rowCount) throw new NotFoundError('Rider account not found.');
    }

    if (profileSets.length) {
      profileValues.push(params.id);
      const updated = await client.query(
        `UPDATE rider_profiles SET ${profileSets.join(', ')}
          WHERE user_id = $${profileValues.length} RETURNING user_id`,
        profileValues
      );
      if (!updated.rowCount) throw new NotFoundError('Rider profile not found.');
    }

    const { rows: [rider] } = await client.query(
      `SELECT u.id, u.full_name, u.email, u.phone, u.status AS account_status,
              rp.status, rp.vehicle_type, rp.vehicle_plate, rp.license_number,
              rp.national_id, rp.rating_avg, rp.rating_count, rp.completed_jobs
         FROM users u JOIN rider_profiles rp ON rp.user_id = u.id
        WHERE u.id = $1 AND u.role = 'rider' AND u.deleted_at IS NULL`,
      [params.id]
    );
    if (!rider) throw new NotFoundError('Rider account not found.');
    return rider;
  });

  await logAudit({
    request,
    actor,
    action: 'rider.profile_updated',
    entityType: 'user',
    entityId: params.id,
    data: { updated_fields: Object.keys(body) },
  });
  return ok(result);
});
