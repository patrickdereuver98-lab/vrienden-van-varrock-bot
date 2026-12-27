import "server-only";

import type { LedenInstellingen } from "@/lib/leden-login";

const API = "https://discord.com/api/v10";
const wacht = () => AbortSignal.timeout(8000);

/**
 * Wisselt de code in, leest alleen het Discord-ID en trekt het token meteen in. Er wordt niets van
 * Discord bewaard. Lukt het niet, dan komt er een reden voor het logboek terug (zonder geheimen).
 */
export async function discordIdVoorCode(code: string, verifier: string, inst: LedenInstellingen): Promise<{ id: string } | { reden: string }> {
  const client = { client_id: inst.clientId, client_secret: inst.clientSecret };
  const res = await fetch(`${API}/oauth2/token`, {
    method: "POST", signal: wacht(), cache: "no-store",
    body: new URLSearchParams({ ...client, grant_type: "authorization_code", code, redirect_uri: inst.redirectUri, code_verifier: verifier }),
  });
  if (!res.ok) {
    const soort = foutcode((await res.json().catch(() => null))?.error);
    return { reden: `Discord weigerde de code (status ${res.status}, ${soort})` };
  }
  const token: unknown = (await res.json())?.access_token;
  if (typeof token !== "string" || !token) return { reden: "Discord gaf geen token" };
  try {
    const ik = await fetch(`${API}/users/@me`, { signal: wacht(), cache: "no-store", headers: { Authorization: `Bearer ${token}` } });
    if (!ik.ok) return { reden: `Discord gaf je ID niet (status ${ik.status})` };
    const id: unknown = (await ik.json())?.id;
    return typeof id === "string" && /^\d{17,20}$/.test(id) ? { id } : { reden: "Discord gaf geen geldig ID" };
  } finally {
    await fetch(`${API}/oauth2/token/revoke`, {
      method: "POST", signal: wacht(), cache: "no-store", body: new URLSearchParams({ ...client, token }),
    }).catch(() => undefined);
  }
}

/** Alleen de korte OAuth-foutcode (zoals invalid_grant), nooit vrije tekst. */
export const foutcode = (w: unknown): string => (typeof w === "string" && /^[a-z_]{1,40}$/.test(w) ? w : "onbekend");
