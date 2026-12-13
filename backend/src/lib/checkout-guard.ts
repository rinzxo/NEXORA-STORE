import type { Request } from "express";

const RATE_WINDOW_MS = 2 * 60 * 1000;
const GUEST_KEY_MAX_REQUESTS = 4;
const GUEST_EMAIL_MAX_REQUESTS = 5;
const GUEST_IP_MAX_REQUESTS = 15;
const SIGNED_IN_MAX_REQUESTS = 30;
const SHARED_DEFAULT_GUEST_EMAIL = "buyer@nexora.store";

const PROFANITY_TERMS = [
  "anjing",
  "anjg",
  "asu",
  "kontol",
  "kntl",
  "memek",
  "mmk",
  "jembut",
  "ngentot",
  "entot",
  "bangsat",
  "bgst",
  "bajingan",
  "pepek",
  "tolol",
  "goblok",
  "fuck",
  "bitch",
  "dick",
  "pussy",
] as const;

const rateLimitBuckets = new Map<string, number[]>();

export function getClientIp(request: Request): string {
  const cfIp = request.headers["cf-connecting-ip"];
  if (typeof cfIp === "string" && cfIp.trim()) {
    return cfIp.trim();
  }

  const realIp = request.headers["x-real-ip"];
  if (typeof realIp === "string" && realIp.trim()) {
    return realIp.trim();
  }

  const forwardedFor = request.headers["x-forwarded-for"];
  if (typeof forwardedFor === "string" && forwardedFor.trim()) {
    return forwardedFor.split(",")[0].trim();
  }

  return request.ip || request.socket.remoteAddress || "unknown";
}

function containsProfanity(value: string): boolean {
  const normalized = value.toLowerCase().replace(/[^a-z0-9]/g, "");
  if (!normalized) {
    return false;
  }
  return PROFANITY_TERMS.some((term) => normalized.includes(term));
}

export function validateCheckoutCustomerInput(input: {
  customerName: string;
  customerEmail: string;
  customerWhatsapp: string;
}): { ok: true } | { ok: false; message: string } {
  const email = input.customerEmail.trim();
  const name = input.customerName.trim();
  const whatsapp = input.customerWhatsapp.trim();

  if (!email) {
    return { ok: false, message: "Email penerima akun wajib diisi." };
  }
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { ok: false, message: "Format email tidak valid." };
  }
  if (name.length > 100) {
    return { ok: false, message: "Nama customer maksimal 100 karakter." };
  }
  if (containsProfanity(name) || containsProfanity(email)) {
    return { ok: false, message: "Gunakan nama dan email yang sopan serta valid." };
  }

  if (whatsapp) {
    const digits = whatsapp.replace(/\D/g, "");
    if (digits.length < 6 || digits.length > 16) {
      return { ok: false, message: "Nomor WhatsApp harus terdiri dari 6–16 digit angka." };
    }
  }

  return { ok: true };
}

function pruneAndCheckBucket(
  bucketKey: string,
  limit: number,
  nowMs: number,
): { allowed: true } | { allowed: false; retryAfterSeconds: number } {
  const cutoff = nowMs - RATE_WINDOW_MS;
  const recent = (rateLimitBuckets.get(bucketKey) ?? []).filter((ts) => ts > cutoff);
  if (recent.length >= limit) {
    rateLimitBuckets.set(bucketKey, recent);
    const oldest = recent[0] ?? nowMs;
    const retryAfterSeconds = Math.max(1, Math.ceil((oldest + RATE_WINDOW_MS - nowMs) / 1000));
    return { allowed: false, retryAfterSeconds };
  }
  return { allowed: true };
}

function recordBucketHit(bucketKey: string, nowMs: number) {
  const cutoff = nowMs - RATE_WINDOW_MS;
  const recent = (rateLimitBuckets.get(bucketKey) ?? []).filter((ts) => ts > cutoff);
  recent.push(nowMs);
  rateLimitBuckets.set(bucketKey, recent);
}

// shortcut: in-memory sliding-window buckets reset on process restart; upgrade to Redis if multi-instance scaling is added
export function checkCheckoutRateLimit(input: {
  ip: string;
  guestCartKey?: string | null;
  email: string;
  userId?: string | null;
  nowMs?: number;
}): { ok: true } | { ok: false; retryAfterSeconds: number; message: string } {
  const nowMs = input.nowMs ?? Date.now();
  const normalizedEmail = input.email.trim().toLowerCase();

  if (rateLimitBuckets.size > 5_000) {
    const cutoff = nowMs - RATE_WINDOW_MS;
    for (const [key, timestamps] of rateLimitBuckets.entries()) {
      const active = timestamps.filter((ts) => ts > cutoff);
      if (active.length === 0) {
        rateLimitBuckets.delete(key);
      } else {
        rateLimitBuckets.set(key, active);
      }
    }
  }

  if (input.userId) {
    const userBucket = `user:${input.userId}`;
    const check = pruneAndCheckBucket(userBucket, SIGNED_IN_MAX_REQUESTS, nowMs);
    if (!check.allowed) {
      return {
        ok: false,
        retryAfterSeconds: check.retryAfterSeconds,
        message: `Terlalu banyak permintaan checkout. Coba lagi dalam ${check.retryAfterSeconds} detik.`,
      };
    }
    recordBucketHit(userBucket, nowMs);
    return { ok: true };
  }

  const keysToCheck: Array<{ key: string; limit: number }> = [
    { key: `ip:${input.ip}`, limit: GUEST_IP_MAX_REQUESTS },
  ];
  if (input.guestCartKey) {
    keysToCheck.push({ key: `guest:${input.guestCartKey}`, limit: GUEST_KEY_MAX_REQUESTS });
  }
  if (normalizedEmail && normalizedEmail !== SHARED_DEFAULT_GUEST_EMAIL) {
    keysToCheck.push({ key: `email:${normalizedEmail}`, limit: GUEST_EMAIL_MAX_REQUESTS });
  }

  for (const entry of keysToCheck) {
    const check = pruneAndCheckBucket(entry.key, entry.limit, nowMs);
    if (!check.allowed) {
      return {
        ok: false,
        retryAfterSeconds: check.retryAfterSeconds,
        message: `Terlalu banyak pembuatan sesi pembayaran berturut-turut. Tunggu ${check.retryAfterSeconds} detik atau selesaikan pembayaran yang sudah dibuat.`,
      };
    }
  }

  for (const entry of keysToCheck) {
    recordBucketHit(entry.key, nowMs);
  }
  return { ok: true };
}

