import "server-only";

import type { LedenInstellingen } from "@/lib/leden-login";

const API = "https://discord.com/api/v10";
const wacht = () => AbortSignal.timeout(8000);

/**
 * Wisselt de code in, leest alleen het Discord-ID en trekt het token meteen in. Er wordt niets van
 * Discord bewaard. Null = niet gelukt.
 */
export async function discordIdVoorCode(code: string, verifier: string, inst: LedenInstellingen): Promise<string | null> {
  const client = { client_id: inst.clientId, client_secret: inst.clientSecret };
  const res = await fetch(`${API}/oauth2/token`, {
    method: "POST", signal: wacht(), cache: "no-store",
    body: new URLSearchParams({ ...client, grant_type: "authorization_code", code, redirect_uri: inst.redirectUri, code_verifier: verifier }),
  });
  if (!res.ok) return null;
  const token: unknown = (await res.json())?.access_token;
  if (typeof token !== "string" || !token) return null;
  try {
    const ik = await fetch(`${API}/users/@me`, { signal: wacht(), cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
    if (!ik.ok) return null;
    const id: unknown = (await ik.json())?.id;
    return typeof id === "string" && /^\d{17,20}$/.test(id) ? id : null;
  } finally {
    await fetch(`${API}/oauth2/token/revoke`, {
      method: "POST", signal: wacht(), cache: "no-store", body: new URLSearchParams({ ...client, token }),
    }).catch(() => undefined);
  }
}
