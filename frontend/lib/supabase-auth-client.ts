"use client";

import { createClient, type Session, type User } from "@supabase/supabase-js";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const supabaseAnonKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export type SupabaseAuthUser = User;

let supabaseClient: ReturnType<typeof createClient> | null | undefined;

function hasSupabaseClientConfig() {
  return Boolean(supabaseUrl && supabaseAnonKey);
}

export function getSupabaseClient() {
  if (supabaseClient !== undefined) {
    return supabaseClient;
  }

  if (!hasSupabaseClientConfig()) {
    supabaseClient = null;
    return supabaseClient;
  }

  supabaseClient = createClient(supabaseUrl!, supabaseAnonKey!, {
    auth: {
      autoRefreshToken: true,
      detectSessionInUrl: true,
      persistSession: true,
    },
  });

  return supabaseClient;
}

export function getSupabaseRedirectUrl() {
  if (typeof window === "undefined") {
    return undefined;
  }

  return `${window.location.origin}/login`;
}

export function getSupabaseDisplayName(user: SupabaseAuthUser | null) {
  if (!user) {
    return null;
  }

  return (
    user.user_metadata?.display_name ??
    user.user_metadata?.full_name ??
    user.user_metadata?.name ??
    null
  ) as string | null;
}

export function getSupabaseProviderIds(user: SupabaseAuthUser | null) {
  return user?.identities?.map((identity) => identity.provider) ?? [];
}

export async function getCurrentIdToken() {
  const supabase = getSupabaseClient();
  if (!supabase) {
    return null;
  }

  const { data, error } = await supabase.auth.getSession();
  if (error) {
    return null;
  }

  return data.session?.access_token ?? null;
}

export function getSessionUser(session: Session | null) {
  return session?.user ?? null;
}
