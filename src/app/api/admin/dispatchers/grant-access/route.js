const { query } = require('@/lib/db');
const { readJson } = require('@/lib/middleware');
const { requireRole } = require('@/lib/auth');
const { ok } = require('@/lib/response');
const { NotFoundError, ConflictError, BadRequestError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');
const { logAudit } = require('@/lib/audit');

exports.dynamic = 'force-dynamic';

exports.POST = withHandler(async (request) => {
  const admin = await requireRole(request, ['admin']);
  const body = await readJson(request);
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  if (!email && !phone) throw new BadRequestError('Enter the employee account email or phone number.');
  if (email && !/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) throw new BadRequestError('Enter a valid email address.');
  const match = await query(
    `SELECT id, full_name, email, phone, role, status, has_dispatch_access
       FROM users
      WHERE deleted_at IS NULL
        AND (($1::citext IS NOT NULL AND email=$1) OR ($2::text IS NOT NULL AND phone=$2))
      LIMIT 2`,
    [email || null, phone || null]
  );
  if (!match.rowCount) throw new NotFoundError('No existing account was found with those details.');
  if (match.rowCount > 1) throw new ConflictError('More than one account matched. Use the exact email address.');
  const found = match.rows[0];
  if (found.role !== 'customer') throw new ConflictError('Dispatch access can only be added to an existing customer account.');
  if (found.has_dispatch_access) throw new ConflictError('This account already has Dispatch access.');
  if (found.status !== 'active') throw new ConflictError('Only active customer accounts can be granted Dispatch access.');
  const { rows: [user] } = await query(
    `UPDATE users
        SET has_dispatch_access=TRUE, session_version=session_version+1, updated_at=NOW()
      WHERE id=$1 AND role='customer' AND has_dispatch_access=FALSE
      RETURNING id, full_name, email, phone, role, status, has_dispatch_access`,
    [found.id]
  );
  if (!user) throw new ConflictError('Dispatch access could not be granted. Refresh and try again.');
  await query(`UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL`, [user.id]);
  await logAudit({ request, actor: admin, action: 'dispatcher.access_granted', entityType: 'user', entityId: user.id });
  return ok({ message: 'Dispatch access granted. The employee can sign in with their existing account.', user });
});
