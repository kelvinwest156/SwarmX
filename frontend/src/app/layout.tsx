import type { Metadata, Viewport } from "next";
import "./globals.css";

const siteUrl = process.env.NEXT_PUBLIC_APP_URL || "https://swarm.app";

export const viewport: Viewport = {
  themeColor: "#7C3AED",
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Swarm — Grow on X in Your Own Voice",
    template: "%s | Swarm",
  },
  description:
    "Five specialist AI agents find niche conversations on X, draft replies and threads in your voice, and wait for your approval—or run on Autopilot.",
  applicationName: "Swarm",
  authors: [{ name: "Swarm Studio", url: siteUrl }],
  generator: "Next.js 14",
  keywords: [
    "Swarm",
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
  creator: "Swarm",
  publisher: "Swarm",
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
    title: "Swarm — Grow on X in Your Own Voice",
    description:
      "Five specialist agents find niche conversations, draft replies and threads in your voice, and wait for your approval—or run on Autopilot.",
    siteName: "Swarm",
    images: [
      {
        url: "/logos/logo_enhanced_chibi_bot.png",
        width: 1024,
        height: 1024,
        alt: "Swarm X Growth Studio",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Swarm — Grow on X in Your Own Voice",
    description:
      "Five specialist agents find niche conversations, draft replies and threads in your voice, and wait for your approval—or run on Autopilot.",
    images: ["/logos/logo_enhanced_chibi_bot.png"],
    creator: "@swarm_studio",
    site: "@swarm_studio",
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
      name: "Swarm",
      applicationCategory: "BusinessApplication",
      operatingSystem: "All modern browsers (Chrome, Safari, Firefox, Edge, Brave)",
      url: siteUrl,
      image: `${siteUrl}/logos/logo_enhanced_chibi_bot.png`,
      screenshot: `${siteUrl}/logos/logo_enhanced_chibi_bot.png`,
      description:
        "Calm X growth in your own voice. Five specialist agents find niche conversations, draft replies and threads in your voice, and wait for your approval—or run on Autopilot.",
      softwareVersion: "2.0.0",
      featureList: [
        "5-agent Swarm (Reply Guy, Commentator, Curator, Scout, Postman)",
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
        name: "Swarm",
        url: siteUrl,
        logo: `${siteUrl}/logos/logo_enhanced_chibi_bot.png`,
      },
    },
    {
      "@type": "WebSite",
      "@id": `${siteUrl}/#website`,
      url: siteUrl,
      name: "Swarm",
      description: "Grow on X in Your Own Voice",
      publisher: {
        "@type": "Organization",
        name: "Swarm",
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
