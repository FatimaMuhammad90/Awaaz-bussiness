const production = process.env.NODE_ENV === 'production';
const api = process.env.API_URL || 'http://localhost:4000';

/** Production: plain static files served by nginx. Development: forward API calls to Express. */
export default {
  poweredByHeader: false,
  ...(production ? { output: 'export' } : {
    skipTrailingSlashRedirect: true,
    async rewrites() {
      return [
        { source: '/api/:path*', destination: `${api}/api/:path*` },
        { source: '/socket.io/', destination: `${api}/socket.io/` },
      ];
    },
  }),
};
