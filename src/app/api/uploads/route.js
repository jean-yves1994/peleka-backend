/**
 * POST /api/uploads
 *
 * Authenticated server-side upload to a private Vercel Blob store.
 * The returned URL points back to our authenticated delivery route; never
 * expose the private Blob URL as a browser/client URL.
 */
const { put } = require('@vercel/blob');
const crypto = require('crypto');
const { requireAuth } = require('@/lib/auth');
const { ok } = require('@/lib/response');
const { BadRequestError, AppError } = require('@/lib/errors');
const { withHandler } = require('@/lib/route-helpers');
const { logAudit } = require('@/lib/audit');
const { privateFileUrl } = require('@/lib/upload');

exports.dynamic = 'force-dynamic';

const MAX_BYTES = 4 * 1024 * 1024;
const ALLOWED = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/heic',
  'application/pdf',
]);
const EXT = {
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'application/pdf': 'pdf',
};

exports.POST = withHandler(async (request) => {
  const user = await requireAuth(request);

  if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.VERCEL_OIDC_TOKEN) {
    throw new AppError(
      'File storage is not configured (BLOB_READ_WRITE_TOKEN missing)',
      500,
      'STORAGE_NOT_CONFIGURED',
    );
  }

  let form;
  try {
    form = await request.formData();
  } catch (_) {
    throw new BadRequestError('Expected multipart/form-data with a "file" field');
  }

  const file = form.get('file');
  if (!file || typeof file.arrayBuffer !== 'function') {
    throw new BadRequestError('No file provided');
  }

  const contentType = (file.type || 'application/octet-stream').toLowerCase();
  if (!ALLOWED.has(contentType)) {
    throw new BadRequestError(
      `Unsupported file type "${contentType}". Allowed: JPEG, PNG, WebP, HEIC, PDF.`,
    );
  }

  const size = Number(file.size || 0);
  if (size > MAX_BYTES) {
    throw new BadRequestError(
      `File is ${(size / 1024 / 1024).toFixed(1)} MB. Maximum is 4 MB — ` +
        'please retake the photo at a lower quality.',
    );
  }
  if (size === 0) throw new BadRequestError('File is empty');

  const purpose = String(form.get('purpose') || 'proof')
    .replace(/[^a-z0-9_-]/gi, '')
    .slice(0, 24) || 'proof';
  const day = new Date().toISOString().slice(0, 10);
  const ext = EXT[contentType] || 'bin';
  const rand = crypto.randomBytes(8).toString('hex');
  const pathname = `${purpose}/${day}/${user.id}-${Date.now()}-${rand}.${ext}`;

  let blob;
  try {
    blob = await put(pathname, file, {
      access: 'private',
      contentType,
      addRandomSuffix: false,
    });
  } catch (e) {
    throw new AppError(
      'Upload failed: ' + (e.message || 'storage error'),
      502,
      'STORAGE_UPLOAD_FAILED',
    );
  }

  await logAudit({
    request,
    actor: user,
    action: 'upload.created',
    entityType: 'upload',
    entityId: null,
    data: { pathname: blob.pathname, size, content_type: contentType, purpose },
  });

  const fileUrl = privateFileUrl(request, blob.pathname);
  return ok({
    url: fileUrl,
    file_url: fileUrl,
    download_url: fileUrl,
    pathname: blob.pathname,
    mime_type: contentType,
    file_size: size,
  });
});
