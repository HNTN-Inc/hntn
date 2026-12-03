/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  transpilePackages: ["@hntn/core", "@hntn/sigmere", "@hntn/sigmere-ui"],
  poweredByHeader: false,
};
export default nextConfig;
