import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { csp, SESSIE_COOKIE } from "@/lib/domein/beveiliging";
import { isOpenbaar } from "@/lib/domein/openbaar";

// /api/openbaar en /api/leden (website vriendenvv.nl) staan hier buiten: die controleren zelf.
// Ververst de Supabase-sessie en stuurt bezoekers zonder sessie naar /login.
// Dit is een snelle eerste check; de echte autorisatie (toegangslijst) zit in
// vereisBeheerder() op elke pagina en in elke server action.
export async function proxy(request: NextRequest) {
  // Een nieuwe nonce per verzoek; Next.js leest hem uit de kop en zet hem op zijn eigen scripts.
  const nonce = Buffer.from(crypto.randomUUID()).toString("base64");
  const regels = csp(nonce, process.env.SUPABASE_URL, process.env.NODE_ENV === "development");
  const door = () => {
    const koppen = new Headers(request.headers);
    koppen.set("Content-Security-Policy", regels);
    const antwoord = NextResponse.next({ request: { headers: koppen } });
    antwoord.headers.set("Content-Security-Policy", regels);
    return antwoord;
  };
  let response = door();
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookieOptions: SESSIE_COOKIE,
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (lijst) => {
        lijst.forEach(({ name, value }) => request.cookies.set(name, value));
        response = door();
        lijst.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });
  const { data } = await supabase.auth.getClaims();

  if (!data?.claims && !isOpenbaar(request.nextUrl.pathname)) {
    const login = request.nextUrl.clone();
    login.pathname = "/login";
    login.search = "";
    return NextResponse.redirect(login);
  }
  return response;
}

export const config = {
  matcher: ["/((?!api/openbaar/|api/leden/|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|ico)$).*)"],
};
