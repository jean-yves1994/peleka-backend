const { query } = require('@/lib/db');
const { readJson, parseListParams } = require('@/lib/middleware');
const { requireRole } = require('@/lib/auth');
const { hashPassword, isPasswordStrong } = require('@/lib/password');
const { created, paginated } = require('@/lib/response');
const { ConflictError, BadRequestError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');
const { logAudit } = require('@/lib/audit');

exports.dynamic = 'force-dynamic';

function validateDetails(body) {
  const full_name = typeof body.full_name === 'string' ? body.full_name.trim() : '';
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const phone = typeof body.phone === 'string' ? body.phone.trim() : '';
  if (full_name.length < 2 || full_name.length > 160) throw new BadRequestError('Enter a valid full name.');
  if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email) || email.length > 160) throw new BadRequestError('Enter a valid email address.');
  if (phone.length < 6 || phone.length > 32 || !/^\\+?[0-9\\s\\-()]+$/.test(phone)) throw new BadRequestError('Enter a valid phone number.');
  return { full_name, email, phone };
}

exports.GET = withHandler(async (request) => {
  await requireRole(request, ['admin']);
  const { page, pageSize, offset, q } = parseListParams(request);
  const url = new URL(request.url);
  const status = url.searchParams.get('status');
  const filters = [\`role='dispatcher'\`, 'deleted_at IS NULL'];
  const params = [];
  if (status === 'active' || status === 'suspended') {
    params.push(status);
    filters.push(\`status=$\${params.length}::user_status\`);
  }
  if (q) {
    params.push(\`%\${q}%\`);
    filters.push(\`(full_name ILIKE $\${params.length} OR email ILIKE $\${params.length} OR phone ILIKE $\${params.length})\`);
  }
  const where = \`WHERE \${filters.join(' AND ')}\`;
  const listParams = [...params, pageSize, offset];
  const { rows } = await query(
    \`SELECT id, full_name, email, phone, role, status, must_change_password, created_at, last_login_at
       FROM users \${where} ORDER BY created_at DESC
       LIMIT $\${listParams.length - 1} OFFSET $\${listParams.length}\`,
    listParams
  );
  const { rows: [{ count }] } = await query(\`SELECT COUNT(*)::int AS count FROM users \${where}\`, params);
  return paginated(rows, { page, pageSize, total: count });
});

exports.POST = withHandler(async (request) => {
  const admin = await requireRole(request, ['admin']);
  const body = await readJson(request);
  const details = validateDetails(body);
  if (!isPasswordStrong(body.password)) {
    throw new BadRequestError('Temporary password must be at least 8 characters and include a letter and a number.');
  }
  const duplicate = await query(
    \`SELECT 1 FROM users WHERE deleted_at IS NULL AND (email=$1 OR phone=$2) LIMIT 1\`,
    [details.email, details.phone]
  );
  if (duplicate.rowCount) throw new ConflictError('An account already uses that email address or phone number.');
  const password_hash = await hashPassword(body.password);
  const { rows: [user] } = await query(
    \`INSERT INTO users (email, phone, password_hash, full_name, role, status, must_change_password)
     VALUES ($1,$2,$3,$4,'dispatcher','active',TRUE)
     RETURNING id, full_name, email, phone, role, status, must_change_password, created_at\`,
    [details.email, details.phone, password_hash, details.full_name]
  );
  await logAudit({ request, actor: admin, action: 'dispatcher.created', entityType: 'user', entityId: user.id });
  return created(user);
});
