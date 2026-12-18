const { query } = require('@/lib/db');
const { requireRole } = require('@/lib/auth');
const { ok } = require('@/lib/response');
const { NotFoundError, ConflictError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');
const { logAudit } = require('@/lib/audit');

exports.dynamic = 'force-dynamic';
exports.POST = withHandler(async (request, { params }) => {
  const admin = await requireRole(request, ['admin']);
  const { rows: [user] } = await query(
    `UPDATE users
        SET has_dispatch_access=FALSE, session_version=session_version+1, updated_at=NOW()
      WHERE id=$1 AND role='customer' AND has_dispatch_access=TRUE AND deleted_at IS NULL
      RETURNING id, full_name, email, phone, role, status, has_dispatch_access`,
    [params.id]
  );
  if (!user) {
    const exists = await query(`SELECT 1 FROM users WHERE id=$1 AND role='customer' AND deleted_at IS NULL`, [params.id]);
    if (!exists.rowCount) throw new NotFoundError('Customer account not found.');
    throw new ConflictError('This customer does not currently have Dispatch access.');
  }
  await query(`UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL`, [user.id]);
  await logAudit({ request, actor: admin, action: 'dispatcher.access_revoked', entityType: 'user', entityId: user.id });
  return ok({ message: 'Dispatch access revoked. The customer account remains active.', user });
});
