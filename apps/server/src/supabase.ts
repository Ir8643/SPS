export interface SupabaseEnv {
  SUPABASE_URL?: string;
  SUPABASE_ANON_KEY?: string;
  SUPABASE_SERVICE_ROLE_KEY?: string;
}

/** Returns the Supabase user id for an access token, or null. */
export async function verifyUser(env: SupabaseEnv, token: string): Promise<string | null> {
  if (!env.SUPABASE_URL || !env.SUPABASE_ANON_KEY || !token) return null;
  try {
    const res = await fetch(`${env.SUPABASE_URL}/auth/v1/user`, {
      headers: { apikey: env.SUPABASE_ANON_KEY, Authorization: `Bearer ${token}` },
    });
    if (!res.ok) return null;
    const user = (await res.json()) as { id?: string };
    return user.id ?? null;
  } catch {
    return null;
  }
}

export interface MatchRecord {
  code: string;
  mode: string;
  map: string;
  winnerTeam: number | null;
  startedAt: number;
  players: Array<{ userId: string | null; name: string; team: number; kills: number; deaths: number; score: number }>;
}

/** Writes a finished match with the service role key. No-op when Supabase is not configured. */
export async function saveMatch(env: SupabaseEnv, m: MatchRecord): Promise<void> {
  if (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY) return;
  const headers = {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    "Content-Type": "application/json",
    Prefer: "return=representation",
  };
  try {
    const res = await fetch(`${env.SUPABASE_URL}/rest/v1/matches`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        room_code: m.code, mode: m.mode, map: m.map, winner_team: m.winnerTeam,
        started_at: new Date(m.startedAt || Date.now()).toISOString(),
      }),
    });
    if (!res.ok) return;
    const [row] = (await res.json()) as Array<{ id: string }>;
    if (!row) return;
    const seen = new Set<string>();
    const players = m.players.map((p) => {
      let name = p.name;
      for (let i = 2; seen.has(name); i++) name = `${p.name} ${i}`;
      seen.add(name);
      return { match_id: row.id, player_id: p.userId, display_name: name, team: p.team, kills: p.kills, deaths: p.deaths, score: p.score };
    });
    await fetch(`${env.SUPABASE_URL}/rest/v1/match_players`, { method: "POST", headers, body: JSON.stringify(players) });
    // Award XP to signed-in players.
    for (const p of m.players) {
      if (!p.userId) continue;
      await fetch(`${env.SUPABASE_URL}/rest/v1/rpc/award_xp`, {
        method: "POST", headers, body: JSON.stringify({ p_user: p.userId, p_xp: 100 + p.kills * 50 + p.score }),
      });
    }
  } catch {
    // Stats are best-effort; never break a match over them.
  }
}
