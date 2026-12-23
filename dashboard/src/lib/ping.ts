import "server-only";

import { VeldFout } from "@/lib/actie-hulp";
import { serverRollen } from "@/lib/data";

/** De gekozen ping-rol, alleen als die echt in de server bestaat. Leeg veld = niet meesturen. */
export async function pingVelden(fd: FormData): Promise<{ ping_rol_id?: string }> {
  const id = String(fd.get("ping_rol") ?? "");
  if (!id) return {};
  if (!(await serverRollen()).some((r) => r.id === id)) throw new VeldFout("ping_rol", "Deze rol bestaat niet (meer). Kies opnieuw.");
  return { ping_rol_id: id };
}
