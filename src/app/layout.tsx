import type { Metadata, Viewport } from "next";
import "./globals.css";
import { PwaRegistrar } from "@/components/PwaRegistrar";

export const viewport: Viewport = {
  themeColor: "#1e3a8a",
};

export const metadata: Metadata = {
  title: "PROMOTOR - PT PLN (Persero) UP3 Banten Selatan",
  description: "Aplikasi Monitoring & Manajemen Konstruksi Terpadu PLN UP3 Banten Selatan",
  manifest: "/manifest.json",
  appleWebApp: {
    capable: true,
    statusBarStyle: "default",
    title: "PROMOTOR PLN",
  },
  icons: {
    icon: "/Logo_PLN.png",
    shortcut: "/Logo_PLN.png",
    apple: "/Logo_PLN.png",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="id" className="h-full antialiased">
      <body className="min-h-full flex flex-col">
        <PwaRegistrar />
        {children}
      </body>
    </html>
  );
}
