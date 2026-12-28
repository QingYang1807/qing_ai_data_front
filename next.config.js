/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  experimental: { cpus: 2, proxyClientMaxBodySize: '256mb' },
  poweredByHeader: false,
  async rewrites() {
    const backend = process.env.DATAOPS_BACKEND_URL;
    if (!backend) return [];
    return [{ source: '/api/dataops/:path*', destination: backend.replace(/\/$/, '') + '/api/dataops/:path*' }];
  },
  async redirects() {
    // Only browser pages on the alias move to the host that owns the login cookie.
    const aliasPages = [
      ['/', '/dashboard'],
      ['/welcome', '/login'],
      ['/login', '/login'],
      // Vercel adds a trailing slash for an empty wildcard, causing an extra 308.
      ['/dashboard', '/dashboard'],
      ['/dashboard/:path+', '/dashboard/:path+'],
      ['/subtitles', '/subtitles'],
      ['/atlas', '/atlas'],
    ];
    return [
      ...aliasPages.map(([source, target]) => ({
        source,
        has: [{ type: 'host', value: 'dataops[.]qingyang[.]ai' }],
        destination: 'https://data.qingyang.ai' + target,
        permanent: false,
      })),
      { source: '/dashboard/dataset/:path*', destination: '/dashboard?view=datasets', permanent: false },
      { source: '/dashboard/processing/:path*', destination: '/dashboard?view=jobs', permanent: false },
      { source: '/dashboard/:path+', destination: '/dashboard', permanent: false },
    ];
  },
  async headers() {
    return [{
      source: '/:path*',
      headers: [
        { key: 'X-Content-Type-Options', value: 'nosniff' },
        { key: 'X-Frame-Options', value: 'DENY' },
        { key: 'Referrer-Policy', value: 'same-origin' },
      ],
    }, {
      source: '/api/dataops/workspaces/:workspace/chatbi/index.html',
      headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
    }, ...['inline', 'office.pdf', 'members/:index/inline', 'members/:index/office.pdf'].map((route) => ({
      source: '/api/dataops/workspaces/:workspace/assets/:asset/' + route,
      headers: [{ key: 'X-Frame-Options', value: 'SAMEORIGIN' }],
    }))];
  },
};
module.exports = nextConfig;
