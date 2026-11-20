import { NextResponse } from 'next/server';
import { webAppOpen } from '@/lib/auth/web-access';

export const dynamic = 'force-dynamic';

/**
 * Whether the app in a browser offers signing up and in, or only the sample-money
 * demo (while the web version is in private testing). Public, and says nothing
 * else. The server enforces it either way; this only keeps the buttons honest.
 */
export function GET() {
  return NextResponse.json({ open: webAppOpen() });
}
