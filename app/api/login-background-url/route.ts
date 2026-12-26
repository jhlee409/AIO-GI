import { NextResponse } from 'next/server';

// Compatibility for older clients. The current login background is a public static asset.
export async function GET() {
    return NextResponse.json({ url: '/login-background.webp' });
}
