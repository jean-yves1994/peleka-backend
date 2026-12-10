const { NextResponse } = require('next/server');
const { AppError } = require('./errors');
const { ZodError } = require('zod');

const ok        = (data, init = {}) => NextResponse.json({ success: true, data }, { status: 200, ...init });
const created   = (data) => NextResponse.json({ success: true, data }, { status: 201 });
const noContent = () => new NextResponse(null, { status: 204 });
const paginated = (items, { page, pageSize, total }) =>
  NextResponse.json({ success: true, data: items, meta: {
    page, pageSize, total, totalPages: Math.max(1, Math.ceil(total / pageSize)) } });
const fail = (status, code, message, details) =>
  NextResponse.json({ success: false, error: { code, message, details } }, { status });

function handleError(err) {
  if (err instanceof ZodError) {
    return fail(422, 'VALIDATION_ERROR', 'Some of the information is invalid. Please review it and try again.', err.flatten());
  }
  if (err instanceof AppError) return fail(err.status, err.code, err.message, err.details);
  if (err && err.code === '23505') return fail(409, 'CONFLICT', 'A record with these details already exists.');
  if (err && err.code === '23503') return fail(409, 'FK_VIOLATION', 'This action refers to a record that is no longer available.');

  // Keep technical details in server logs only. API consumers always receive
  // a useful, safe message regardless of NODE_ENV.
  console.error('[unhandled]', err);
  const message = /blob|storage|upload/i.test(String(err?.name || '') + ' ' + String(err?.message || ''))
    ? 'We could not save the file. Please try again. If the problem continues, contact Peleka support.'
    : 'We could not complete your request. Please try again. If the problem continues, contact Peleka support.';
  return fail(500, 'INTERNAL_ERROR', message);
}

module.exports = { ok, created, noContent, paginated, fail, handleError };
