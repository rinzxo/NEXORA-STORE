import type { Metadata } from "next";
import { AppSplashScreen } from "@/components/app-splash-screen";
import { AuthProvider } from "@/components/auth-provider";
import { RoleRedirector } from "@/components/role-redirector";
import { StorefrontPromoPopup } from "@/components/storefront-promo-popup";
import { getSiteUrl } from "@/lib/site-url";
import "./globals.css";

function resolveMetadataBase() {
  try {
    return new URL(getSiteUrl());
  } catch {
    return undefined;
  }
}

export const metadata: Metadata = {
  metadataBase: resolveMetadataBase(),
  title: {
    default: "Nexora Store",
    template: "%s | Nexora Store",
  },
  description:
    "Nexora Store adalah tempat belanja akun premium dan layanan digital yang cepat, aman, dan jelas. Pilih produk favorit, bayar instan via payment gateway, lalu terima akses akun dengan proses yang rapi dan responsif.",
  applicationName: "Nexora Store",
  keywords: [
    "Nexora Store",
    "akun premium",
    "layanan digital",
    "langganan premium",
    "beli akun premium",
    "payment gateway",
    "top up digital",
    "marketplace digital",
  ],
  alternates: {
    canonical: "/",
  },
  openGraph: {
    type: "website",
    locale: "id_ID",
    url: "/",
    siteName: "Nexora Store",
    title: "Nexora Store",
    description:
      "Belanja akun premium dan layanan digital jadi lebih cepat, aman, dan praktis. Pembayaran via payment gateway instan, verifikasi rapi, dan akses akun dikirim tanpa ribet.",
    images: [
      {
        url: "/opengraph-image.png",
        width: 1080,
        height: 1080,
        alt: "Nexora Store",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "Nexora Store",
    description:
      "Belanja akun premium dan layanan digital dengan checkout yang cepat, pembayaran gateway instan, dan pengiriman akun yang jelas.",
    images: ["/twitter-image.png"],
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="id" suppressHydrationWarning data-theme="dark" className="dark">
      <body suppressHydrationWarning className="bg-[#09090b] font-sans text-zinc-100 antialiased">
        <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/@flaticon/flaticon-uicons@3.3.1/css/solid/straight.css" />
        <AuthProvider>
          <AppSplashScreen />
          <RoleRedirector />
          <StorefrontPromoPopup />
          {children}
        </AuthProvider>
      </body>
    </html>
  );
}
