const { withTransaction } = require('@/lib/db');
const { requireRole } = require('@/lib/auth');
const { ok } = require('@/lib/response');
const { NotFoundError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');
const { logAudit } = require('@/lib/audit');

exports.dynamic = 'force-dynamic';
exports.POST = withHandler(async (request, { params }) => {
  const admin = await requireRole(request, ['admin']);
  const user = await withTransaction(async (client) => {
    const { rows: [found] } = await client.query(
      `SELECT id, full_name FROM users WHERE id=$1 AND role='dispatcher' AND deleted_at IS NULL FOR UPDATE`,
      [params.id]
    );
    if (!found) throw new NotFoundError('Dispatch account not found.');
    await client.query(`UPDATE users SET status='suspended', session_version=session_version+1, updated_at=NOW() WHERE id=$1`, [params.id]);
    await client.query(`UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL`, [params.id]);
    return found;
  });
  await logAudit({ request, actor: admin, action: 'dispatcher.deactivated', entityType: 'user', entityId: user.id });
  return ok({ message: 'Dispatch account deactivated. All existing sessions have been revoked.', user });
});
