import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { isOpenbaar } from "@/lib/domein/openbaar";

// Ververst de Supabase-sessie en stuurt bezoekers zonder sessie naar /login.
// Dit is een snelle eerste check; de echte autorisatie (toegangslijst) zit in
// vereisBeheerder() op elke pagina en in elke server action.
export async function proxy(request: NextRequest) {
  let response = NextResponse.next({ request });
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll: () => request.cookies.getAll(),
      setAll: (lijst) => {
        lijst.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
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
  matcher: ["/((?!api/openbaar/|_next/static|_next/image|favicon.ico|.*\\.(?:png|svg|ico)$).*)"],
};
