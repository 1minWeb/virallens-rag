/** @type {import('next').NextConfig} */
const API = process.env.API_URL || 'http://localhost:4000';

const nextConfig = {
  reactStrictMode: true,
  // Proxy API calls to the Express backend so the browser talks to one origin
  // (no CORS in dev, and cookies "just work").
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API}/api/:path*` }];
  },
};

export default nextConfig;
