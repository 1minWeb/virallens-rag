/** @type {import('next').NextConfig} */
const API = process.env.API_URL || 'http://localhost:4000';

const nextConfig = {
  reactStrictMode: true,
  // Proxy API calls to the Express backend so the browser talks to one origin
  // (no CORS in dev, and cookies "just work").
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${API}/api/:path*` }];
  },
  webpack: (config) => {
    // pdfjs-dist pulls in the Node-only `canvas` package as an optional dependency;
    // in the browser it uses the native canvas, so stub it out of the client bundle.
    config.resolve.alias = { ...config.resolve.alias, canvas: false };
    return config;
  },
};

export default nextConfig;
