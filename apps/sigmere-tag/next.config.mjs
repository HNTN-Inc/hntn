/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@hntn/core", "@hntn/sigmere", ],
  poweredByHeader: false,
};
export default nextConfig;
