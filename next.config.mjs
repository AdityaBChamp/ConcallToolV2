/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // bse-proxy is a standalone Express service, keep it out of the Next build
  eslint: { ignoreDuringBuilds: true },
  // unpdf bundles pdf.js and better-sqlite3 is a native addon; keep both external
  // so the server build doesn't try to bundle them.
  experimental: { serverComponentsExternalPackages: ["unpdf", "better-sqlite3"] },
};

export default nextConfig;
