import type { Request } from "express";
import { normalizeDepositBalance } from "./deposit";
import { nowIso } from "./utils";
import { verifySupabaseAccessToken } from "../services/supabase-auth";
import type { Runtime } from "./helpers";
import type { AuthenticatedUser, UserProfile, UserRole, ViewerRole } from "../types";

export const DEFAULT_USER_ROLE: UserRole = "customer";
export const GUEST_VIEWER_ROLE: ViewerRole = "guest";
export const GUEST_CART_HEADER = "x-guest-cart-key";
export const DEVELOPER_IMPERSONATE_EMAIL_HEADER = "x-developer-impersonate-email";
const AUTH_RESOLVE_TIMEOUT_MS = Number(process.env.AUTH_RESOLVE_TIMEOUT_MS ?? 10_000);

export type RequestAuthContext = {
  user: AuthenticatedUser | null;
  guestCartKey: string | null;
  viewerRole: ViewerRole;
  cartScopeKey: string;
};

function normalizeRole(value: unknown): UserRole {
  return value === "owner" || value === "developer" || value === "stocker" || value === "reseller" || value === "customer"
    ? value
    : DEFAULT_USER_ROLE;
}

function normalizeGuestCartKey(value: string | null) {
  if (!value) {
    return null;
  }

  const sanitized = value.trim().toLowerCase().replace(/[^a-z0-9_-]+/g, "");
  return sanitized || null;
}

function hasActiveResellerMembership(profile: Pick<UserProfile, "role" | "resellerExpiresAt"> | null) {
  if (!profile || profile.role !== "reseller") {
    return false;
  }

  if (!profile.resellerExpiresAt) {
    return true;
  }

  return new Date(profile.resellerExpiresAt).getTime() > Date.now();
}

async function withAuthTimeout<T>(promise: Promise<T>, fallbackValue: T, label: string) {
  let timeoutHandle: NodeJS.Timeout | null = null;

  const timeoutPromise = new Promise<T>((resolve) => {
    timeoutHandle = setTimeout(() => {
      console.warn(`[auth] ${label} timed out after ${AUTH_RESOLVE_TIMEOUT_MS}ms. Falling back.`);
      resolve(fallbackValue);
    }, AUTH_RESOLVE_TIMEOUT_MS);
  });

  try {
    return await Promise.race([promise, timeoutPromise]);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

async function resolveProfileWithTimeout<T>(promise: Promise<T>, label: string) {
  let timeoutHandle: NodeJS.Timeout | null = null;

  const timeoutPromise = new Promise<{ timedOut: true; value: null }>((resolve) => {
    timeoutHandle = setTimeout(() => {
      console.warn(`[auth] ${label} timed out after ${AUTH_RESOLVE_TIMEOUT_MS}ms. Keeping token role without writing profile.`);
      resolve({ timedOut: true, value: null });
    }, AUTH_RESOLVE_TIMEOUT_MS);
  });

  try {
    return await Promise.race([
      promise.then((value) => ({ timedOut: false as const, value })),
      timeoutPromise,
    ]);
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

export async function resolveRequestAuth(runtime: Runtime, request: Request): Promise<RequestAuthContext> {
  const guestCartKey = normalizeGuestCartKey(request.headers[GUEST_CART_HEADER] as string | undefined ?? null);
  const authorization = String(request.headers.authorization ?? "").trim();

  if (!authorization.toLowerCase().startsWith("bearer ")) {
    return {
      user: null,
      guestCartKey,
      viewerRole: GUEST_VIEWER_ROLE,
      cartScopeKey: guestCartKey ?? "guest-default",
    };
  }

  const idToken = authorization.slice(7).trim();
  if (!idToken) {
    return {
      user: null,
      guestCartKey,
      viewerRole: GUEST_VIEWER_ROLE,
      cartScopeKey: guestCartKey ?? "guest-default",
    };
  }

  try {
    const decoded = await withAuthTimeout(
      verifySupabaseAccessToken(idToken).then((token) => ({
        uid: token.uid,
        email: token.email,
        name: token.name,
        role: token.role,
      })),
      null,
      "verifySupabaseAccessToken",
    );
    if (!decoded) {
      return {
        user: null,
        guestCartKey,
        viewerRole: GUEST_VIEWER_ROLE,
        cartScopeKey: guestCartKey ?? "guest-default",
      };
    }

    const profileResult = await resolveProfileWithTimeout(
      runtime.store.getUserProfileAnyMode(decoded.uid),
      "getUserProfileAnyMode",
    );
    let existingProfile = profileResult.value;

    if (existingProfile?.role === "reseller" && !hasActiveResellerMembership(existingProfile)) {
      try {
        existingProfile = await runtime.store.setUserRole(decoded.uid, "customer", {
          resellerActivatedAt: null,
          resellerExpiresAt: null,
        });
      } catch {
        existingProfile = {
          ...existingProfile,
          role: "customer",
          resellerActivatedAt: null,
          resellerExpiresAt: null,
        };
      }
    }

    const tokenRole = normalizeRole(decoded.role);
    const profileRole = normalizeRole(existingProfile?.role);
    const role = existingProfile?.role ? profileRole : tokenRole;
    const status = existingProfile?.status ?? "active";
    const depositBalance = normalizeDepositBalance(existingProfile?.depositBalance);

    const nextProfile: UserProfile = {
      ...(existingProfile ?? {}),
      uid: decoded.uid,
      email: decoded.email || existingProfile?.email || "",
      displayName: decoded.name ?? existingProfile?.displayName ?? null,
      whatsappNumber: existingProfile?.whatsappNumber ?? null,
      role,
      resellerActivatedAt: role === "reseller" ? existingProfile?.resellerActivatedAt ?? null : null,
      resellerExpiresAt:
        role === "reseller" && hasActiveResellerMembership(existingProfile)
          ? existingProfile?.resellerExpiresAt ?? null
          : null,
      depositBalance,
      status,
      createdAt: existingProfile?.createdAt ?? nowIso(),
      updatedAt: existingProfile?.updatedAt ?? nowIso(),
    };

    const shouldPersistProfile =
      !existingProfile ||
      existingProfile.email !== nextProfile.email ||
      existingProfile.displayName !== nextProfile.displayName ||
      existingProfile.role !== nextProfile.role ||
      existingProfile.status !== nextProfile.status;

    if (!profileResult.timedOut && shouldPersistProfile) {
      void runtime.store.saveUserProfile({
        ...nextProfile,
        updatedAt: nowIso(),
      }).catch(() => {
        // Keep auth usable even if profile persistence temporarily fails.
      });
    }

    const rawImpersonationEmail = String(
      request.headers[DEVELOPER_IMPERSONATE_EMAIL_HEADER] as string | undefined ?? "",
    ).trim().toLowerCase();
    const isAdminRoute =
      request.originalUrl.startsWith("/admin") || request.originalUrl.startsWith("/sandbox/admin");
    if (
      rawImpersonationEmail &&
      !isAdminRoute &&
      nextProfile.status === "active" &&
      (nextProfile.role === "developer" || nextProfile.role === "owner")
    ) {
      try {
        const impersonatedProfile = await runtime.store.getUserProfileByEmail(rawImpersonationEmail);
        const impersonatedRole = normalizeRole(impersonatedProfile?.role);
        if (!impersonatedProfile || impersonatedProfile.status !== "active") {
          throw new Error("Supabase impersonation target profile is not active.");
        }

        return {
          user: {
            uid: impersonatedProfile.uid,
            email: impersonatedProfile.email || rawImpersonationEmail,
            displayName: impersonatedProfile.displayName,
            whatsappNumber: impersonatedProfile.whatsappNumber,
            role: impersonatedRole,
            resellerActivatedAt: impersonatedProfile.resellerActivatedAt ?? null,
            resellerExpiresAt:
              impersonatedRole === "reseller" && hasActiveResellerMembership(impersonatedProfile)
                ? impersonatedProfile.resellerExpiresAt ?? null
                : null,
            depositBalance: normalizeDepositBalance(impersonatedProfile.depositBalance),
            status: impersonatedProfile.status,
          },
          guestCartKey,
          viewerRole: impersonatedRole,
          cartScopeKey: impersonatedProfile.uid,
        };
      } catch {
        // Ignore invalid impersonation targets and continue as the original developer session.
      }
    }

    return {
      user: {
        uid: nextProfile.uid,
        email: nextProfile.email,
        displayName: nextProfile.displayName,
        whatsappNumber: nextProfile.whatsappNumber,
        role: nextProfile.role,
        resellerActivatedAt: nextProfile.resellerActivatedAt ?? null,
        resellerExpiresAt: nextProfile.resellerExpiresAt ?? null,
        depositBalance,
        status: nextProfile.status,
      },
      guestCartKey,
      viewerRole: nextProfile.role,
      cartScopeKey: nextProfile.uid,
    };
  } catch {
    return {
      user: null,
      guestCartKey,
      viewerRole: GUEST_VIEWER_ROLE,
      cartScopeKey: guestCartKey ?? "guest-default",
    };
  }
}

export function requireSignedInUser(auth: RequestAuthContext) {
  return auth.user != null && auth.user.status === "active";
}

export function isOwner(auth: RequestAuthContext) {
  return auth.user?.role === "owner" && auth.user.status === "active";
}

export function isDeveloper(auth: RequestAuthContext) {
  return auth.user?.role === "developer" && auth.user.status === "active";
}

export function isStocker(auth: RequestAuthContext) {
  return auth.user?.role === "stocker" && auth.user.status === "active";
}

export function isReseller(auth: RequestAuthContext) {
  return auth.user?.role === "reseller" && auth.user.status === "active";
}
