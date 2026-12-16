const { withTransaction } = require('@/lib/db');
const { readJson } = require('@/lib/middleware');
const { requireRole } = require('@/lib/auth');
const { hashPassword, isPasswordStrong } = require('@/lib/password');
const { ok } = require('@/lib/response');
const { NotFoundError, BadRequestError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');
const { logAudit } = require('@/lib/audit');

exports.dynamic = 'force-dynamic';
exports.POST = withHandler(async (request, { params }) => {
  const admin = await requireRole(request, ['admin']);
  const body = await readJson(request);
  if (!isPasswordStrong(body.password)) throw new BadRequestError('Temporary password must be at least 8 characters and include a letter and a number.');
  const password_hash = await hashPassword(body.password);
  const user = await withTransaction(async (client) => {
    const { rows: [found] } = await client.query(
      `SELECT id, full_name FROM users WHERE id=$1 AND role='dispatcher' AND deleted_at IS NULL FOR UPDATE`,
      [params.id]
    );
    if (!found) throw new NotFoundError('Dispatch account not found.');
    await client.query(
      `UPDATE users SET password_hash=$1, must_change_password=TRUE, session_version=session_version+1, updated_at=NOW() WHERE id=$2`,
      [password_hash, params.id]
    );
    await client.query(`UPDATE refresh_tokens SET revoked_at=NOW() WHERE user_id=$1 AND revoked_at IS NULL`, [params.id]);
    return found;
  });
  await logAudit({ request, actor: admin, action: 'dispatcher.password_reset', entityType: 'user', entityId: user.id });
  return ok({ message: 'Temporary password set. The employee must change it at next login.', user });
});
