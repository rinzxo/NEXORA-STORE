type SupabaseAuthUserResponse = {
  id: string;
  email?: string | null;
  user_metadata?: Record<string, unknown> | null;
  app_metadata?: Record<string, unknown> | null;
};

function normalizeBaseUrl(value: string) {
  return value.trim().replace(/\/+$/, "").replace(/\/rest\/v1$/, "");
}

function readSupabaseAuthConfig() {
  const url = normalizeBaseUrl(String(process.env.SUPABASE_URL ?? ""));
  const apiKey = String(
    process.env.SUPABASE_SECRET_KEY ??
      process.env.SUPABASE_SERVICE_ROLE_KEY ??
      "",
  ).trim();

  if (!url || !apiKey) {
    throw new Error("Supabase Auth is selected but SUPABASE_URL and SUPABASE_SECRET_KEY are not configured.");
  }

  return {
    authUrl: `${url}/auth/v1`,
    apiKey,
  };
}

function readString(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export async function verifySupabaseAccessToken(accessToken: string, retryCount = 0): Promise<{ uid: string; email: string; name: string | null; role: unknown }> {
  const { authUrl, apiKey } = readSupabaseAuthConfig();
  
  let response: Response;
  try {
    response = await fetch(`${authUrl}/user`, {
      headers: {
        apikey: apiKey,
        Authorization: `Bearer ${accessToken}`,
      },
    });
  } catch (error) {
    if (error instanceof TypeError && retryCount < 2) {
      await new Promise((resolve) => setTimeout(resolve, 500 * (retryCount + 1)));
      return verifySupabaseAccessToken(accessToken, retryCount + 1);
    }
    if (error instanceof Error && error.message === "fetch failed") {
      throw new Error(`Supabase Auth connection failed: ${error.message}. Please check your network and SUPABASE_URL.`);
    }
    throw error;
  }

  if (!response.ok) {
    throw new Error(`Supabase token verification failed: ${response.status}`);
  }

  const user = await response.json() as SupabaseAuthUserResponse;
  const metadata = user.user_metadata ?? {};
  const appMetadata = user.app_metadata ?? {};

  return {
    uid: user.id,
    email: user.email ?? "",
    name:
      readString(metadata.display_name) ??
      readString(metadata.full_name) ??
      readString(metadata.name),
    role: appMetadata.role,
  };
}
