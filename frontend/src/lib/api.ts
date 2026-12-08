/**
 * API base URL normalization for split Vercel (frontend) + Render (backend) deployments.
 * When NEXT_PUBLIC_API_URL is configured (e.g. https://swarm-api.onrender.com),
 * all /api/* calls target the remote Render backend directly.
 * When unset (local Next.js dev server or monolithic FastAPI static hosting), relative /api/* paths are used.
 */

export function getApiBaseUrl(): string {
  const raw = (process.env.NEXT_PUBLIC_API_URL || "").trim();
  if (!raw) return "";
  let clean = raw.replace(/\/+$/, "");
  if (clean.toLowerCase().endsWith("/api")) {
    clean = clean.slice(0, -4).replace(/\/+$/, "");
  }
  return clean;
}

export function buildApiUrl(path: string): string {
  if (!path) return path;
  if (/^https?:\/\//i.test(path)) return path;
  const base = getApiBaseUrl();
  if (!base) return path;
  const normalizedPath = path.startsWith("/") ? path : `/${path}`;
  return `${base}${normalizedPath}`;
}
