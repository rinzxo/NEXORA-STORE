export type DataStoreProvider = "supabase" | "local";

function normalizeEnv(value: string | undefined) {
  return String(value ?? "").trim().toLowerCase();
}

export function isFirestoreEnabled() {
  return false;
}

export function getDataStoreProvider(): DataStoreProvider {
  const provider = normalizeEnv(process.env.DATA_STORE_PROVIDER);
  return provider === "local" ? "local" : "supabase";
}
