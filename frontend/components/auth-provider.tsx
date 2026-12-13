"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import {
  clearDeveloperImpersonation,
  clearStorefrontBootstrapCache,
  getCurrentUserProfile,
  getCurrentUserProfileWithToken,
  getDeveloperImpersonationEmail,
  mergeGuestCart,
  setUserRole,
  setDeveloperImpersonationEmail,
  subscribeDeveloperImpersonation,
  updateCurrentUserProfile,
} from "@/lib/api";
import {
  getSessionUser,
  getSupabaseClient,
  getSupabaseDisplayName,
  getSupabaseRedirectUrl,
  type SupabaseAuthUser,
} from "@/lib/supabase-auth-client";
import type { AuthenticatedUser, UserRole } from "@/lib/types";
import { getGuestCartKey } from "@/lib/utils";

type AuthContextValue = {
  user: AuthenticatedUser | null;
  firebaseUser: SupabaseAuthUser | null;
  isLoading: boolean;
  isConfigured: boolean;
  impersonationEmail: string | null;
  login(email: string, password: string): Promise<void>;
  loginWithGoogle(): Promise<void>;
  register(email: string, password: string, displayName: string): Promise<void>;
  logout(): Promise<void>;
  refreshProfile(): Promise<void>;
  updateAccountProfile(payload: { displayName?: string; whatsappNumber?: string }): Promise<void>;
  sendResetPassword(): Promise<void>;
  promoteUser(uid: string, role: UserRole): Promise<void>;
  startDeveloperImpersonation(email: string): Promise<void>;
  stopDeveloperImpersonation(): Promise<void>;
};

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const supabase = getSupabaseClient();
  const pathname = usePathname();
  const [firebaseUser, setFirebaseUser] = useState<SupabaseAuthUser | null>(null);
  const [user, setUser] = useState<AuthenticatedUser | null>(null);
  const [impersonationEmail, setImpersonationEmail] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const currentSupabaseUserRef = useRef<SupabaseAuthUser | null>(null);
  const mergedGuestCartForUserRef = useRef<string | null>(null);

  const buildFallbackUser = useCallback((nextUser: SupabaseAuthUser): AuthenticatedUser => {
    return {
      uid: nextUser.id,
      email: nextUser.email ?? "",
      displayName: getSupabaseDisplayName(nextUser),
      whatsappNumber: null,
      role: "customer",
      resellerActivatedAt: null,
      resellerExpiresAt: null,
      depositBalance: 0,
      status: "active",
    };
  }, []);

  const refreshProfile = useCallback(async (idTokenOverride?: string) => {
    try {
      const profile = idTokenOverride
        ? await getCurrentUserProfileWithToken(idTokenOverride)
        : await getCurrentUserProfile();
      setUser(profile);
    } catch (profileError) {
      const activeUser = currentSupabaseUserRef.current;
      if (!activeUser) {
        setUser(null);
        return;
      }

      const fallbackUser = buildFallbackUser(activeUser);
      setUser((current) => current ?? fallbackUser);
      console.warn("Profile refresh failed; using Supabase auth fallback profile.", profileError);
    }
  }, [buildFallbackUser]);

  useEffect(() => {
    if (!supabase) {
      setIsLoading(false);
      return;
    }

    let cancelled = false;

    async function handleAuthUser(nextUser: SupabaseAuthUser | null, accessToken?: string | null) {
      const previousUserId = currentSupabaseUserRef.current?.id ?? null;
      const nextUserId = nextUser?.id ?? null;
      currentSupabaseUserRef.current = nextUser;
      setFirebaseUser(nextUser);

      if (!nextUser) {
        if (previousUserId) {
          clearStorefrontBootstrapCache();
        }
        mergedGuestCartForUserRef.current = null;
        setUser(null);
        setIsLoading(false);
        return;
      }

      if (previousUserId !== nextUserId) {
        clearStorefrontBootstrapCache();
      }
      setIsLoading(true);

      try {
        const fallbackUser = buildFallbackUser(nextUser);
        setUser((current) => current ?? fallbackUser);
        await refreshProfile(accessToken ?? undefined);
      } catch {
        try {
          const fallbackUser = buildFallbackUser(nextUser);
          setUser(fallbackUser);
        } catch {
          setUser({
            uid: nextUser.id,
            email: nextUser.email ?? "",
            displayName: getSupabaseDisplayName(nextUser),
            whatsappNumber: null,
            role: "customer",
            resellerActivatedAt: null,
            resellerExpiresAt: null,
            status: "active",
          });
        }
      }

      if (mergedGuestCartForUserRef.current !== nextUser.id) {
        try {
          await mergeGuestCart(getGuestCartKey("production"));
          mergedGuestCartForUserRef.current = nextUser.id;
        } catch {
          // Keep auth usable even if cart merge fails.
        }
      }
      setIsLoading(false);
    }

    void supabase.auth.getSession()
      .then(({ data }) => {
        if (cancelled) {
          return;
        }

        return handleAuthUser(getSessionUser(data.session), data.session?.access_token ?? null);
      })
      .catch(() => {
        if (!cancelled) {
          setIsLoading(false);
        }
      });

    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      if (cancelled) {
        return;
      }

      if (event === "INITIAL_SESSION" || event === "TOKEN_REFRESHED") {
        return;
      }

      void handleAuthUser(getSessionUser(session), session?.access_token ?? null);
    });

    return () => {
      cancelled = true;
      subscription.subscription.unsubscribe();
    };
  }, [buildFallbackUser, refreshProfile, supabase]);

  useEffect(() => {
    setImpersonationEmail(getDeveloperImpersonationEmail());
    return subscribeDeveloperImpersonation(() => {
      setImpersonationEmail(getDeveloperImpersonationEmail());
    });
  }, []);

  useEffect(() => {
    if (!firebaseUser) {
      return;
    }

    void refreshProfile();
  }, [firebaseUser, pathname, refreshProfile]);

  const value = useMemo<AuthContextValue>(() => ({
    user,
    firebaseUser,
    isLoading,
    isConfigured: Boolean(supabase),
    impersonationEmail,
    async login(email: string, password: string) {
      if (!supabase) {
        throw new Error("Supabase Auth client is not configured.");
      }

      setIsLoading(true);
      try {
        const { error } = await supabase.auth.signInWithPassword({
          email,
          password,
        });
        if (error) {
          throw error;
        }
      } finally {
        setIsLoading(false);
      }
    },
    async loginWithGoogle() {
      if (!supabase) {
        throw new Error("Supabase Auth client is not configured.");
      }

      setIsLoading(true);
      try {
        const { error } = await supabase.auth.signInWithOAuth({
          provider: "google",
          options: {
            redirectTo: getSupabaseRedirectUrl(),
            queryParams: {
              prompt: "select_account",
            },
          },
        });
        if (error) {
          throw error;
        }
      } finally {
        setIsLoading(false);
      }
    },
    async register(email: string, password: string, displayName: string) {
      if (!supabase) {
        throw new Error("Supabase Auth client is not configured.");
      }

      setIsLoading(true);
      try {
        const { error } = await supabase.auth.signUp({
          email,
          password,
          options: {
            data: {
              display_name: displayName.trim() || null,
              full_name: displayName.trim() || null,
            },
            emailRedirectTo: getSupabaseRedirectUrl(),
          },
        });
        if (error) {
          throw error;
        }
      } finally {
        setIsLoading(false);
      }
    },
    async logout() {
      if (!supabase) {
        return;
      }

      clearDeveloperImpersonation();
      await supabase.auth.signOut();
      clearStorefrontBootstrapCache();
      setUser(null);
      setFirebaseUser(null);
    },
    refreshProfile,
    async updateAccountProfile(payload: { displayName?: string; whatsappNumber?: string }) {
      if (!supabase || !firebaseUser) {
        throw new Error("Login required.");
      }

      const nextDisplayName = payload.displayName?.trim();
      if (typeof nextDisplayName === "string" && nextDisplayName !== getSupabaseDisplayName(firebaseUser)) {
        const { error } = await supabase.auth.updateUser({
          data: {
            display_name: nextDisplayName || null,
            full_name: nextDisplayName || null,
          },
        });
        if (error) {
          throw error;
        }
      }

      const profile = await updateCurrentUserProfile(payload);
      setUser(profile);
    },
    async sendResetPassword() {
      if (!supabase || !firebaseUser?.email) {
        throw new Error("Email akun tidak tersedia.");
      }

      const { error } = await supabase.auth.resetPasswordForEmail(firebaseUser.email, {
        redirectTo: getSupabaseRedirectUrl(),
      });
      if (error) {
        throw error;
      }
    },
    async promoteUser(uid: string, role: UserRole) {
      await setUserRole(uid, role);
      await refreshProfile();
    },
    async startDeveloperImpersonation(email: string) {
      setDeveloperImpersonationEmail(email);
      await refreshProfile();
    },
    async stopDeveloperImpersonation() {
      clearDeveloperImpersonation();
      await refreshProfile();
    },
  }), [firebaseUser, impersonationEmail, isLoading, refreshProfile, supabase, user]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth must be used within AuthProvider");
  }
  return context;
}
