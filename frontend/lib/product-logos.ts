import type { Product } from "@/lib/types";

export type ProductLogoPreset = {
  key: string;
  label: string;
  url: string;
  aliases: RegExp[];
};

export const PRODUCT_LOGO_PRESETS: ProductLogoPreset[] = [
  {
    key: "netflix",
    label: "Netflix",
    url: "https://svgl.app/library/netflix-icon.svg",
    aliases: [/netflix/i],
  },
  {
    key: "spotify",
    label: "Spotify",
    url: "https://svgl.app/library/spotify.svg",
    aliases: [/spotify/i],
  },
  {
    key: "canva",
    label: "Canva",
    url: "https://svgl.app/library/canva.svg",
    aliases: [/canva/i],
  },
  {
    key: "youtube",
    label: "YouTube",
    url: "https://svgl.app/library/youtube.svg",
    aliases: [/youtube/i],
  },
  {
    key: "chatgpt",
    label: "ChatGPT",
    url: "https://svgl.app/library/openai.svg",
    aliases: [/chatgpt/i, /openai/i],
  },
];

const PRODUCT_LOGOS_BY_ID: Record<string, string> = {
  "spotify-family": PRODUCT_LOGO_PRESETS.find((preset) => preset.key === "spotify")?.url ?? "",
  "canva-pro": PRODUCT_LOGO_PRESETS.find((preset) => preset.key === "canva")?.url ?? "",
  "youtube-premium": PRODUCT_LOGO_PRESETS.find((preset) => preset.key === "youtube")?.url ?? "",
  "netflix-premium": PRODUCT_LOGO_PRESETS.find((preset) => preset.key === "netflix")?.url ?? "",
};

export function resolveAutomaticProductLogoUrl(product: Pick<Product, "id" | "name">) {
  const logoById = PRODUCT_LOGOS_BY_ID[product.id];
  if (logoById) {
    return logoById;
  }

  return PRODUCT_LOGO_PRESETS.find((preset) => preset.aliases.some((pattern) => pattern.test(product.name)))?.url ?? null;
}

export function resolveProductLogoUrl(product: Product) {
  if (product.productLogoUrl) {
    return product.productLogoUrl;
  }

  return resolveAutomaticProductLogoUrl(product);
}
