import type { Request, Response } from "express";

const DEFAULT_PAGE = 1;
const DEFAULT_LIMIT = 20;
const MAX_LIMIT = 20;
const MAX_SEARCH_LENGTH = 80;
const MAX_IMAGE_DATA_URL_BYTES = 2_500_000;
const IMAGE_DATA_URL_PATTERN = /^data:image\/(?:png|jpe?g|webp);base64,[a-z0-9+/=\s]+$/i;

export function setPrivateShortCache(response: Response, seconds = 15) {
  response.setHeader("Cache-Control", `private, max-age=${seconds}, stale-while-revalidate=${seconds * 2}`);
}

export function parseBoundedPagination(request: Request) {
  const rawPage = request.query.page;
  const rawLimit = request.query.limit;
  const page = Number(rawPage ?? DEFAULT_PAGE);
  const limit = Number(rawLimit ?? DEFAULT_LIMIT);

  if (!Number.isFinite(page) || !Number.isFinite(limit)) {
    return { ok: false as const, message: "page and limit must be valid numbers" };
  }

  const normalizedPage = Math.floor(page);
  const normalizedLimit = Math.floor(limit);
  if (normalizedPage < 1 || normalizedLimit < 1 || normalizedLimit > MAX_LIMIT) {
    return { ok: false as const, message: `page must be >= 1 and limit must be between 1 and ${MAX_LIMIT}` };
  }

  return {
    ok: true as const,
    page: normalizedPage,
    limit: normalizedLimit,
    offset: (normalizedPage - 1) * normalizedLimit,
  };
}

export function normalizeBoundedText(value: unknown, fieldName: string, maxLength = MAX_SEARCH_LENGTH) {
  const normalized = String(value ?? "").trim();
  if (normalized.length > maxLength) {
    return { ok: false as const, message: `${fieldName} is too long` };
  }

  return { ok: true as const, value: normalized };
}

export function validateImageDataUrl(value: unknown, fieldName = "imageDataUrl") {
  const imageDataUrl = String(value ?? "").trim();
  if (!imageDataUrl) {
    return { ok: false as const, message: `${fieldName} is required` };
  }

  if (Buffer.byteLength(imageDataUrl, "utf8") > MAX_IMAGE_DATA_URL_BYTES) {
    return { ok: false as const, message: `${fieldName} is too large` };
  }

  if (!IMAGE_DATA_URL_PATTERN.test(imageDataUrl)) {
    return { ok: false as const, message: `${fieldName} must be a png, jpg, jpeg, or webp data URL` };
  }

  return { ok: true as const, value: imageDataUrl };
}

export function shouldPersistDatabaseImageDataUrl() {
  return process.env.ALLOW_DATABASE_IMAGE_DATA_URL === "true";
}

export function getPersistableImageDataUrl(imageDataUrl: string) {
  return shouldPersistDatabaseImageDataUrl() ? imageDataUrl : "";
}
