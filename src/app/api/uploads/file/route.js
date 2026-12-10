const { get } = require('@vercel/blob');
const { requireAuth } = require('@/lib/auth');
const { query } = require('@/lib/db');
const { NotFoundError, ForbiddenError, BadRequestError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');

exports.dynamic = 'force-dynamic';

exports.GET = withHandler(async (request) => {
  const user = await requireAuth(request);
  const url = new URL(request.url);
  const pathname = url.searchParams.get('pathname');

  if (
    !pathname ||
    pathname.length > 512 ||
    pathname.startsWith('/') ||
    pathname.includes('..') ||
    pathname.includes('\\') ||
    !/^[a-zA-Z0-9_./-]+$/.test(pathname)
  ) {
    throw new BadRequestError('A valid Blob pathname is required');
  }

  const isAdmin = user.role === 'admin' || user.role === 'dispatcher';
  const filename = pathname.split('/').pop() || '';
  const isUploader = filename.startsWith(`${user.id}-`);
  const suffix = `/${pathname}`;

  // Proof files are visible only to the shipment's customer, assigned rider,
  // or an admin/dispatcher, and only while the file is linked to that shipment.
  const { rows: proofRows } = await query(
    `SELECT s.customer_id, s.rider_id
       FROM shipment_proofs sp
       JOIN shipments s ON s.id = sp.shipment_id
      WHERE right(sp.file_url, length($1)) = $1
      LIMIT 1`,
    [suffix]
  );

  let authorized = isUploader;
  if (proofRows[0]) {
    const shipment = proofRows[0];
    authorized =
      (user.id === shipment.customer_id) ||
      (user.id === shipment.rider_id) ||
      isAdmin;
  } else if (isAdmin) {
    // Complaint attachments are stored as JSON. Admin access is granted only
    // after the uploaded file has been attached to a complaint.
    const { rows: complaintRows } = await query(
      `SELECT 1 FROM complaints
        WHERE position($1 in attachments::text) > 0
         OR position($2 in attachments::text) > 0
        LIMIT 1`,
      [pathname, encodeURIComponent(pathname)]
    );
    authorized = complaintRows.length > 0;
  }

  if (!authorized) throw new ForbiddenError('You are not allowed to view this file');

  let result;
  try {
    result = await get(pathname, { access: 'private' });
  } catch (error) {
    if (error?.status === 404 || error?.statusCode === 404) {
      throw new NotFoundError('File not found');
    }
    throw error;
  }
  if (!result || result.statusCode !== 200) throw new NotFoundError('File not found');

  return new Response(result.stream, {
    status: 200,
    headers: {
      'Content-Type': result.blob.contentType || 'application/octet-stream',
      'Content-Disposition': 'inline',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, no-store',
    },
  });
});
