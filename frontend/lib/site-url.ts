const DEFAULT_SITE_URL = "https://nexora.store";

export function getSiteUrl() {
  const rawUrl =
    process.env.NEXT_PUBLIC_SITE_URL ??
    process.env.NEXT_PUBLIC_APP_URL ??
    (process.env.NETLIFY_URL ? `https://${process.env.NETLIFY_URL}` : null) ??
    DEFAULT_SITE_URL;

  return rawUrl.replace(/\/$/, "");
}
