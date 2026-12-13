import type { MetadataRoute } from "next";
import { getSiteUrl } from "@/lib/site-url";

export const dynamic = "force-static";

export default function robots(): MetadataRoute.Robots {
  const siteUrl = getSiteUrl();

  return {
    rules: [
      {
        userAgent: "*",
        allow: ["/", "/catalog", "/login", "/terms-of-service", "/privacy-policy"],
        disallow: [
          "/admin",
          "/sandbox",
          "/checkout",
          "/tracking",
          "/account",
          "/cart",
          "/reseller",
        ],
      },
    ],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
