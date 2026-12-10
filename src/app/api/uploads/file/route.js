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
    pathname.includes('\\\\') ||
    !/^[a-zA-Z0-9_./-]+$/.test(pathname)
  ) {
    throw new BadRequestError('The requested file could not be found.');
  }

  const isAdmin = user.role === 'admin' || user.role === 'dispatcher';
  const suffix = `/${pathname}`;

  // Resolve the exact stored private Blob URL through a proof record. This
  // both verifies shipment-level access and prevents arbitrary Blob reads.
  const { rows: proofRows } = await query(
    `SELECT sp.file_url, s.customer_id, s.rider_id
       FROM shipment_proofs sp
       JOIN shipments s ON s.id = sp.shipment_id
      WHERE right(sp.file_url, length($1)) = $1
      LIMIT 1`,
    [suffix]
  );

  let blobUrl = null;
  let authorized = false;
  if (proofRows[0]) {
    const proof = proofRows[0];
    authorized =
      user.id === proof.customer_id ||
      user.id === proof.rider_id ||
      isAdmin;
    blobUrl = proof.file_url;
  } else if (isAdmin) {
    // Complaint attachments may also reference files uploaded through the
    // generic private upload endpoint.
    const { rows: complaintRows } = await query(
      `SELECT attachments
         FROM complaints
        WHERE position($1 in attachments::text) > 0
           OR position($2 in attachments::text) > 0
        LIMIT 1`,
      [pathname, encodeURIComponent(pathname)]
    );
    authorized = complaintRows.length > 0;
    if (authorized) blobUrl = pathname;
  }

  if (!authorized || !blobUrl) {
    throw new ForbiddenError('You are not allowed to view this file.');
  }

  let result;
  try {
    result = await get(blobUrl, { access: 'private' });
  } catch (error) {
    if (error?.status === 404 || error?.statusCode === 404) {
      throw new NotFoundError('This proof photo is no longer available.');
    }
    throw error;
  }
  if (!result || result.statusCode !== 200 || !result.stream) {
    throw new NotFoundError('This proof photo is no longer available.');
  }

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
