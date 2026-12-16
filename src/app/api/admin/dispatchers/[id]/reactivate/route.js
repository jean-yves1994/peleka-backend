const { query } = require('@/lib/db');
const { requireRole } = require('@/lib/auth');
const { ok } = require('@/lib/response');
const { NotFoundError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');
const { logAudit } = require('@/lib/audit');

exports.dynamic = 'force-dynamic';
exports.POST = withHandler(async (request, { params }) => {
  const admin = await requireRole(request, ['admin']);
  const { rows: [user] } = await query(
    \`UPDATE users SET status='active', updated_at=NOW()
      WHERE id=$1 AND role='dispatcher' AND status='suspended' AND deleted_at IS NULL
      RETURNING id, full_name, email, phone, role, status, must_change_password\`,
    [params.id]
  );
  if (!user) throw new NotFoundError('Suspended Dispatch account not found.');
  await logAudit({ request, actor: admin, action: 'dispatcher.reactivated', entityType: 'user', entityId: user.id });
  return ok(user);
});
