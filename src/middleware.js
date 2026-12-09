import { NextResponse } from 'next/server';

const ALLOWED_ORIGINS = new Set([
  'https://www.pelekaapp.com',
  'https://pelekaapp.com',
  'https://www.admin.pelekaapp.com',
  'https://admin.pelekaapp.com',
]);

function getAllowedOrigin(request) {
  const origin = request.headers.get('origin');

  if (!origin) return null;

  if (ALLOWED_ORIGINS.has(origin)) {
    return origin;
  }

  // Flutter Web and other local development servers use dynamic ports.
  // Allow HTTP origins only when the hostname is an exact loopback host.
  try {
    const url = new URL(origin);
    const isLocalhost =
      url.origin === origin &&
      url.protocol === 'http:' &&
      (url.hostname === 'localhost' ||
        url.hostname === '127.0.0.1' ||
        url.hostname === '[::1]');

    if (isLocalhost) {
      return origin;
    }
  } catch {
    return null;
  }

  return null;
}

function applyCors(response, origin) {
  if (!origin) return response;

  response.headers.set('Access-Control-Allow-Origin', origin);
  response.headers.set(
    'Access-Control-Allow-Methods',
    'GET,POST,PUT,PATCH,DELETE,OPTIONS'
  );
  response.headers.set(
    'Access-Control-Allow-Headers',
    'Content-Type, Authorization, X-Requested-With, Accept, ngrok-skip-browser-warning'
  );
  response.headers.set('Access-Control-Max-Age', '86400');
  response.headers.append('Vary', 'Origin');

  return response;
}

export function middleware(request) {
  const origin = getAllowedOrigin(request);

  if (request.method === 'OPTIONS') {
    if (!origin) {
      return new NextResponse(null, { status: 403 });
    }

    return applyCors(new NextResponse(null, { status: 204 }), origin);
  }

  return applyCors(NextResponse.next(), origin);
}

export const config = {
  matcher: ['/api/:path*'],
};
