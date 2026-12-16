const { query } = require('@/lib/db');
const { readJson } = require('@/lib/middleware');
const { requireRole } = require('@/lib/auth');
const { ok } = require('@/lib/response');
const { NotFoundError, ConflictError, BadRequestError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');
const { logAudit } = require('@/lib/audit');

exports.dynamic = 'force-dynamic';
exports.PATCH = withHandler(async (request, { params }) => {
  const admin = await requireRole(request, ['admin']);
  const body = await readJson(request);
  const full_name = typeof body.full_name === 'string' ? body.full_name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  if (full_name.length < 2 || full_name.length > 160) throw new BadRequestError('Enter a valid full name.');
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 160) throw new BadRequestError('Enter a valid email address.');
  if (phone.length < 6 || phone.length > 32 || !/^\\+?[0-9\\s\\-()]+$/.test(phone)) throw new BadRequestError('Enter a valid phone number.');
  const duplicate = await query(
    \`SELECT 1 FROM users WHERE id <> $1 AND deleted_at IS NULL AND (email=$2 OR phone=$3) LIMIT 1\`,
    [params.id, email, phone]
  );
  if (duplicate.rowCount) throw new ConflictError('Another account already uses that email address or phone number.');
  const { rows: [user] } = await query(
    \`UPDATE users SET full_name=$1, email=$2, phone=$3, updated_at=NOW()
      WHERE id=$4 AND role='dispatcher' AND deleted_at IS NULL
      RETURNING id, full_name, email, phone, role, status, must_change_password, created_at, last_login_at\`,
    [full_name, email, phone, params.id]
  );
  if (!user) throw new NotFoundError('Dispatch account not found.');
  await logAudit({ request, actor: admin, action: 'dispatcher.profile_updated', entityType: 'user', entityId: user.id, data: { updated_fields: ['full_name','email','phone'] } });
  return ok(user);
});
