const feed = 'https://raw.githubusercontent.com/QingYang1807/qing_ai_data_front/atlas-feed/feed.json.gz';
export const dynamic = 'force-dynamic';

// Stream the public, data-only branch. No cookies, user-controlled URLs or search terms leave the site.
export async function GET() {
  try {
    const upstream = await fetch(feed, { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(9000) });
    if (upstream.ok && upstream.body && Number(upstream.headers.get('content-length')) <= 7500000) {
      return new Response(upstream.body, {
        headers: {
          'Content-Type': 'application/gzip',
          'Cache-Control': 'public, max-age=300, s-maxage=900, stale-while-revalidate=43200',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
  } catch {
    // The client retries the static snapshot shipped with this release.
  }
  return new Response(null, { status: 503, headers: { 'Cache-Control': 'no-store' } });
}
