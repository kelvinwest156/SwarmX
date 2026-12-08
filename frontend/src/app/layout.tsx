import type { Metadata, Viewport } from "next";
import "./globals.css";

const siteUrl =
  process.env.NEXT_PUBLIC_APP_URL ||
  (process.env.VERCEL_PROJECT_PRODUCTION_URL
    ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
    : "https://swarm-frontend-brown.vercel.app");

export const viewport: Viewport = {
  themeColor: "#7C3AED",
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "SwarmX — Grow on X on autopilot.",
    template: "%s | SwarmX",
  },
  description:
    "Grow on X on autopilot. Five specialist AI agents find niche conversations on X, draft replies and threads in your voice, and wait for your approval—or run on Autopilot.",
  applicationName: "SwarmX",
  authors: [{ name: "SwarmX", url: siteUrl }],
  generator: "Next.js 14",
  keywords: [
    "SwarmX",
    "Grow on X on autopilot",
    "X growth",
    "Twitter growth tool",
    "AI reply agent",
    "Voice Memory",
    "Topic Radar",
    "Knowledge Repo",
    "Autopilot scheduling",
    "encrypted cloud cookie sync",
    "creator studio",
  ],
  creator: "SwarmX",
  publisher: "SwarmX",
  category: "technology",
  alternates: {
    canonical: "/",
  },
  icons: {
    icon: [
      { url: "/logos/logo_enhanced_chibi_bot.png", type: "image/png" },
      { url: "/logos/logo_enhanced_chibi_bot.png", sizes: "32x32", type: "image/png" },
      { url: "/logos/logo_enhanced_chibi_bot.png", sizes: "16x16", type: "image/png" },
    ],
    shortcut: "/logos/logo_enhanced_chibi_bot.png",
    apple: [
      { url: "/logos/logo_enhanced_chibi_bot.png", sizes: "180x180", type: "image/png" },
    ],
  },
  openGraph: {
    type: "website",
    locale: "en_US",
    url: siteUrl,
    title: "SwarmX — Grow on X on autopilot.",
    description:
      "Grow on X on autopilot. Five specialist agents find niche conversations, draft replies and threads in your voice, and wait for your approval—or run on Autopilot.",
    siteName: "SwarmX",
    images: [
      {
        url: "/logos/logo_enhanced_chibi_bot.png",
        width: 1024,
        height: 1024,
        alt: "SwarmX — Grow on X on autopilot.",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "SwarmX — Grow on X on autopilot.",
    description:
      "Grow on X on autopilot. Five specialist agents find niche conversations, draft replies and threads in your voice, and wait for your approval—or run on Autopilot.",
    images: ["/logos/logo_enhanced_chibi_bot.png"],
    creator: "@swarmx",
    site: "@swarmx",
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      "max-video-preview": -1,
      "max-image-preview": "large",
      "max-snippet": -1,
    },
  },
};

const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": ["SoftwareApplication", "WebApplication"],
      "@id": `${siteUrl}/#software`,
      name: "SwarmX",
      applicationCategory: "BusinessApplication",
      operatingSystem: "All modern browsers (Chrome, Safari, Firefox, Edge, Brave)",
      url: siteUrl,
      image: `${siteUrl}/logos/logo_enhanced_chibi_bot.png`,
      screenshot: `${siteUrl}/logos/logo_enhanced_chibi_bot.png`,
      description:
        "Grow on X on autopilot. Five specialist agents find niche conversations, draft replies and threads in your voice, and wait for your approval—or run on Autopilot.",
      softwareVersion: "2.0.0",
      featureList: [
        "5-agent SwarmX team (Reply Guy, Commentator, Curator, Scout, Postman)",
        "Voice Memory calibrated from your edits",
        "Encrypted cookie sync in isolated workspaces",
        "Topic Radar live niche scanning",
        "Serialized Approval Queue with urgency scoring",
        "Circadian active hours and natural pacing",
      ],
      offers: {
        "@type": "Offer",
        price: "0",
        priceCurrency: "USD",
        availability: "https://schema.org/InStock",
      },
      author: {
        "@type": "Organization",
        name: "SwarmX",
        url: siteUrl,
        logo: `${siteUrl}/logos/logo_enhanced_chibi_bot.png`,
      },
    },
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      url: siteUrl,
      name: "SwarmX",
      description: "Grow on X on autopilot.",
      publisher: {
        "@type": "Organization",
        name: "SwarmX",
        url: siteUrl,
        logo: `${siteUrl}/logos/logo_enhanced_chibi_bot.png`,
      },
    },
    {
      "@type": "FAQPage",
      "@id": `${siteUrl}/#faq`,
      mainEntity: [
        {
          "@type": "Question",
          name: "Are my X passwords safe?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "We never ask for your password. Sessions sync through encrypted cookies in isolated workspaces.",
          },
        },
        {
          "@type": "Question",
          name: "Will it post without my approval?",
          acceptedAnswer: {
            "@type": "Answer",
            text: "Never by default. Everything lands in your Queue first unless you explicitly turn on Autopilot.",
          },
        },
      ],
    },
  ],
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <head>
        <link rel="icon" href="/logos/logo_enhanced_chibi_bot.png" type="image/png" />
        <link
          href="https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Mono:wght@400;700&display=swap"
          rel="stylesheet"
        />
        <link
          href="https://fonts.googleapis.com/css2?family=Material+Symbols+Outlined:wght,FILL@100..700,0..1&display=block"
          rel="stylesheet"
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
        />
      </head>
      <body className="min-h-screen bg-light-background dark:bg-dark-background text-light-on-surface dark:text-dark-on-surface font-body antialiased transition-colors duration-200">
        {children}
      </body>
    </html>
  );
}
