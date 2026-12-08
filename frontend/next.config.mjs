/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === 'production';
const isVercel = process.env.VERCEL === '1' || process.env.NEXT_BUILD_TARGET === 'vercel';

function normalizeOrigin(raw) {
  const clean = (raw || '').trim().replace(/\/+$/, '');
  if (!clean) return '';
  return clean.toLowerCase().endsWith('/api') ? clean.slice(0, -4).replace(/\/+$/, '') : clean;
}

const backendOrigin = normalizeOrigin(
  process.env.BACKEND_URL || process.env.NEXT_PUBLIC_API_URL || (!isProd ? 'http://127.0.0.1:8000' : '')
);

const nextConfig = {
  // Vercel builds natively as a standard Next.js app; local/monolithic builds still export static files into out/
  ...(isVercel ? {} : { output: 'export' }),
  images: {
    unoptimized: true,
  },
  env: {
    NEXT_PUBLIC_API_URL: normalizeOrigin(process.env.NEXT_PUBLIC_API_URL || ''),
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL || 'https://gvmgoqsinfvuwezszmjd.supabase.co',
    NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Imd2bWdvcXNpbmZ2dXdlenN6bWpkIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTMxOTQ0NTEsImV4cCI6MjEwODc3MDQ1MX0.fTjCup-vjlk3Y7ZAWmNsBGz05YfysQrClzQJJ8IJb1A',
  },
  ...(!isProd || isVercel
    ? {
        async rewrites() {
          if (!backendOrigin) return [];
          return [
            {
              source: '/api/:path*',
              destination: `${backendOrigin}/api/:path*`,
            },
          ];
        },
      }
    : {}),
};

export default nextConfig;
