import type { Metadata, Viewport } from "next";
import "@/styles/globals.css";
import { ThemeSync } from "@/components/common/ThemeSync";

export const metadata: Metadata = {
  title: "MeZShip — Anonymous Proximity Chat",
  description:
    "Ephemeral, distance-based 1-to-1 random conversations with people nearby. No profiles. No history. Just a conversation.",
  icons: {
    icon: [
      { url: "/favicon.ico", sizes: "any" },
      { url: "/favicon.svg", type: "image/svg+xml" },
      { url: "/favicon-32x32.png", sizes: "32x32", type: "image/png" },
      { url: "/favicon-16x16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [
      { url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" },
    ],
    shortcut: "/favicon.ico",
  },
  manifest: "/site.webmanifest",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  interactiveWidget: "resizes-content",
  themeColor: "#F7FAF8",
};

const COLOR_SCHEME_INIT_SCRIPT = `try{var m=document.querySelector('meta[name="color-scheme"]');var s=localStorage.getItem("color-scheme");if(s==="light"||s==="dark"||s==="light dark"){m.content=s;var t=document.querySelector('meta[name="theme-color"]');if(t){var d=s==="dark"||(s==="light dark"&&window.matchMedia("(prefers-color-scheme: dark)").matches);t.content=d?"#0A0F0D":"#F7FAF8";}}}catch(e){}`;

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light" />
        <script dangerouslySetInnerHTML={{ __html: COLOR_SCHEME_INIT_SCRIPT }} />
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=IBM+Plex+Mono:wght@400;500;600;700&family=Inter:wght@400;500;600;700&family=Space+Grotesk:wght@500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body
        className="antialiased h-full w-full overflow-hidden flex flex-col bg-ink text-paper font-body selection:bg-signal/20 selection:text-signal"
        suppressHydrationWarning
      >
        <ThemeSync />
        {children}
      </body>
    </html>
  );
}
