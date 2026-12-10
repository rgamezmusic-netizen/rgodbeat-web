import type { NextConfig } from "next";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
const supabaseHostname = (() => {
  if (!supabaseUrl) return null;
  try {
    const parsed = new URL(supabaseUrl);
    return parsed.protocol === "https:" || parsed.hostname === "localhost" ? parsed.hostname : null;
  } catch {
    return null;
  }
})();

const r2PublicUrl = (
  process.env.NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_URL?.trim() ||
  process.env.CLOUDFLARE_R2_PUBLIC_URL?.trim() ||
  ""
);
const r2Hostname = (() => {
  if (!r2PublicUrl) return null;
  try {
    const parsed = new URL(r2PublicUrl);
    return parsed.protocol === "https:" ? parsed.hostname : null;
  } catch {
    return null;
  }
})();

const nextConfig: NextConfig = {
  env: {
    NEXT_PUBLIC_CLOUDFLARE_R2_PUBLIC_URL: r2PublicUrl,
  },
  async headers() {
    return [{
      source: '/manifest.json',
      headers: [{ key: 'Content-Type', value: 'application/manifest+json' }],
    }, {
      source: '/sw.js',
      headers: [
        { key: 'Content-Type', value: 'application/javascript' },
        { key: 'Cache-Control', value: 'no-cache, no-store, must-revalidate' },
        { key: 'Service-Worker-Allowed', value: '/studio' },
      ],
    }];
  },
  images: {
    formats: ["image/webp"],
    remotePatterns: [
      ...(supabaseHostname ? [{
        protocol: (supabaseHostname === "localhost" ? "http" : "https") as "http" | "https",
        hostname: supabaseHostname,
        pathname: "/storage/v1/object/public/rgodbeat-public/**",
      }] : []),
      ...(r2Hostname ? [{
        protocol: "https" as const,
        hostname: r2Hostname,
        pathname: "/covers/**",
      }] : []),
    ],
  },
  outputFileTracingIncludes: {
    "/api/download/*": ["./public/images/rgodbeat-logo.png"],
    // This binary is checked in the admin page and Studio status route as
    // well as executed in the publish route. Trace it in each server bundle.
    "/admin/youtube": ["./node_modules/ffmpeg-static/ffmpeg"],
    "/api/studio/youtube/status": ["./node_modules/ffmpeg-static/ffmpeg"],
    "/api/studio/youtube/publish": [
      "./node_modules/ffmpeg-static/ffmpeg",
      "./public/images/rgodbeat-studio-logo.png",
      "./public/images/studio-stage-background.jpg",
      "./public/fonts/LyricFont.ttf"
    ],
  },
  experimental: {
    // Keep completed page payloads when navigating away and back.
    staleTimes: { dynamic: 300, static: 300 },
    serverActions: {
      bodySizeLimit: "250mb",
    },
    proxyClientMaxBodySize: "250mb",
  },
};

export default nextConfig;
