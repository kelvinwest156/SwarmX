/** @type {import('next').NextConfig} */
const nextConfig = {
  ...(process.env.VERCEL === "1" ? {} : { output: "export" }),
  images: {
    unoptimized: true,
  },
};

export default nextConfig;
