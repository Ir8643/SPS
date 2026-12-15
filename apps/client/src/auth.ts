import type { SupabaseClient } from "@supabase/supabase-js";

export interface Account {
  client: SupabaseClient;
  userId: string | null;
  email: string | null;
  username: string | null;
  level: number;
  /** Granted every gun regardless of level. */
  allGuns: boolean;
  /** Granted the top career level. */
  maxLevel: boolean;
}

let account: Account | null = null;

/** Loads Supabase only if the server is configured for it. */
export async function initAuth(): Promise<Account | null> {
  try {
    const res = await fetch("/api/config");
    if (!res.ok) return null;
    const cfg = (await res.json()) as { supabaseUrl: string | null; supabaseAnonKey: string | null };
    if (!cfg.supabaseUrl || !cfg.supabaseAnonKey) return null;
    const { createClient } = await import("@supabase/supabase-js");
    const client = createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);
    account = { client, userId: null, email: null, username: null, level: 1, allGuns: false, maxLevel: false };
    const { data } = await client.auth.getSession();
    if (data.session) await loadProfile(data.session.user.id, data.session.user.email ?? null);
    return account;
  } catch {
    return null;
  }
}

async function loadProfile(userId: string, email: string | null) {
  if (!account) return;
  account.userId = userId;
  account.email = email;
  const { data } = await account.client.from("profiles").select("username, level").eq("id", userId).maybeSingle();
  account.username = (data?.username as string | undefined) ?? null;
  account.level = (data?.level as number | undefined) ?? 1;
  const { data: grant } = await account.client.from("account_unlocks").select("all_guns, max_level").eq("user_id", userId).maybeSingle();
  account.allGuns = grant?.all_guns === true;
  account.maxLevel = grant?.max_level === true;
}

/** Re-reads the session after a sign-in or sign-out. */
export async function refreshSession(): Promise<void> {
  if (!account) return;
  const { data } = await account.client.auth.getSession();
  if (data.session) await loadProfile(data.session.user.id, data.session.user.email ?? null);
  else { account.userId = null; account.username = null; account.email = null; account.allGuns = false; account.maxLevel = false; }
}

export async function sendMagicLink(email: string): Promise<string | null> {
  if (!account) return "Accounts are not set up on this server yet.";
  const { error } = await account.client.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin } });
  return error ? error.message : null;
}

export async function ensureProfile(name: string): Promise<void> {
  if (!account?.userId || account.username) return;
  const { error } = await account.client.from("profiles").insert({ id: account.userId, username: name });
  if (!error) account.username = name;
}

export async function signOut() {
  await account?.client.auth.signOut();
  if (account) { account.userId = null; account.username = null; account.email = null; account.allGuns = false; account.maxLevel = false; }
}

export async function accessToken(): Promise<string | undefined> {
  const { data } = (await account?.client.auth.getSession()) ?? { data: { session: null } };
  return data.session?.access_token;
}

export async function leaderboard(): Promise<Array<{ username: string; level: number; kills: number; deaths: number; matches: number }>> {
  if (!account) return [];
  const { data } = await account.client.from("leaderboard").select("username, level, kills, deaths, matches").order("kills", { ascending: false }).limit(10);
  return (data as Array<{ username: string; level: number; kills: number; deaths: number; matches: number }>) ?? [];
}
