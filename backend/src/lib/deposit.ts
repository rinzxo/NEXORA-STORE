import { nowIso } from "./utils";
import type { Runtime } from "./helpers";
import type { UserProfile } from "../types";

export const MIN_RESELLER_DEPOSIT_AMOUNT = 10_000;
export const MAX_RESELLER_DEPOSIT_AMOUNT = 10_000_000;

const userDepositLocks = new Map<string, Promise<void>>();

export function normalizeDepositBalance(value: unknown): number {
  const numeric = Number(value ?? 0);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return 0;
  }
  return Math.round(numeric);
}

// shortcut: in-process per-uid mutex serializes concurrent deposit changes on single-instance backend; upgrade to DB row lock/RPC when scaling horizontally
export async function withUserDepositLock<T>(uid: string, task: () => Promise<T>): Promise<T> {
  const key = uid.trim();
  const previous = userDepositLocks.get(key) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current, () => current);
  userDepositLocks.set(key, chained);

  await previous.catch(() => undefined);
  try {
    return await task();
  } finally {
    release();
    if (userDepositLocks.get(key) === chained) {
      userDepositLocks.delete(key);
    }
  }
}

export async function adjustUserDepositBalance(
  runtime: Runtime,
  uid: string,
  delta: number,
  fallbackEmail = "",
): Promise<
  | { ok: true; previousBalance: number; balance: number; profile: UserProfile }
  | { ok: false; previousBalance: number; balance: number; message: string }
> {
  const roundedDelta = Math.round(Number(delta) || 0);
  const existingProfile = await runtime.store.getUserProfile(uid);
  const previousBalance = normalizeDepositBalance(existingProfile?.depositBalance);
  const nextBalance = previousBalance + roundedDelta;

  if (nextBalance < 0) {
    return {
      ok: false,
      previousBalance,
      balance: previousBalance,
      message: "Saldo deposit tidak mencukupi.",
    };
  }

  const now = nowIso();
  const nextProfile: UserProfile = {
    ...(existingProfile ?? {}),
    uid,
    email: existingProfile?.email || fallbackEmail,
    displayName: existingProfile?.displayName ?? null,
    whatsappNumber: existingProfile?.whatsappNumber ?? null,
    role: existingProfile?.role ?? "reseller",
    resellerActivatedAt: existingProfile?.resellerActivatedAt ?? null,
    resellerExpiresAt: existingProfile?.resellerExpiresAt ?? null,
    depositBalance: nextBalance,
    status: existingProfile?.status ?? "active",
    createdAt: existingProfile?.createdAt ?? now,
    updatedAt: now,
  };

  await runtime.store.saveUserProfile(nextProfile);
  return {
    ok: true,
    previousBalance,
    balance: nextBalance,
    profile: nextProfile,
  };
}

