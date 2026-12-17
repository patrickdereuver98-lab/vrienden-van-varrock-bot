import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel } from "@/components/ui";
import { beheerGebruiker } from "@/lib/acties-accounts";
import { vereisAdmin } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Gebruikers" };

type Knoppen = { actie: string; label: string; variant?: "primair" | "secundair" | "gevaar" }[];

function Acties({ id, knoppen }: { id: string; knoppen: Knoppen }) {
  return (
    <ActieFormulier actie={beheerGebruiker} className="flex flex-wrap gap-2">
      <input type="hidden" name="id" value={id} />
      {knoppen.map((k) => (
        <Knop key={k.actie} naam="actie" waarde={k.actie} variant={k.variant ?? "secundair"}>{k.label}</Knop>
      ))}
    </ActieFormulier>
  );
}

export default async function GebruikersPagina() {
  const ik = await vereisAdmin();
  const gebruikers = await data.dashboardGebruikers();
  const wachtend = gebruikers.filter((g) => g.status === "wachtend");
  const actief = gebruikers.filter((g) => g.status === "goedgekeurd");
  const geweigerd = gebruikers.filter((g) => g.status === "geweigerd");

  return (
    <>
      <PaginaKop
        titel="Gebruikers"
        uitleg="Wie in het dashboard mag. Nieuwe mensen loggen in met Discord of maken een account aan; jij keurt ze hier goed. Beheerders kunnen alles behalve accounts beheren; admins kunnen ook dat."
      />
      <div className="grid gap-6">
        <Kaart titel={`Aanvragen (${wachtend.length})`}>
          <Tabel koppen={["Gebruikersnaam", "Via", "Aangevraagd", ""]} leeg={!wachtend.length}>
            {wachtend.map((g) => (
              <tr key={g.user_id}>
                <td className="font-medium text-white">{g.gebruikersnaam}</td>
                <td><Badge soort={g.methode === "discord" ? "goud" : "neutraal"}>{g.methode}</Badge></td>
                <td className="whitespace-nowrap text-slate-400">{toonTijd(g.aangevraagd_op)}</td>
                <td><Acties id={g.user_id} knoppen={[
                  { actie: "goedkeuren", label: "Goedkeuren", variant: "primair" },
                  { actie: "weigeren", label: "Weigeren" },
                ]} /></td>
              </tr>
            ))}
          </Tabel>
        </Kaart>

        <Kaart titel={`Met toegang (${actief.length})`}>
          <Tabel koppen={["Gebruikersnaam", "Rol", "Goedgekeurd door", ""]} leeg={!actief.length}>
            {actief.map((g) => (
              <tr key={g.user_id}>
                <td className="font-medium text-white">{g.gebruikersnaam}</td>
                <td><Badge soort={g.rol === "admin" ? "goud" : "neutraal"}>{g.rol}</Badge></td>
                <td className="text-slate-400">{g.beoordeeld_door ?? "–"}</td>
                <td>{g.user_id === ik.userId ? <span className="text-xs text-slate-500">dit ben jij</span> : (
                  <Acties id={g.user_id} knoppen={[
                    g.rol === "admin"
                      ? { actie: "beheerder", label: "Maak beheerder" }
                      : { actie: "admin", label: "Maak admin" },
                    { actie: "weigeren", label: "Toegang intrekken", variant: "gevaar" },
                  ]} />
                )}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>

        <Kaart titel={`Geweigerd of ingetrokken (${geweigerd.length})`}>
          <Tabel koppen={["Gebruikersnaam", "Door", ""]} leeg={!geweigerd.length}>
            {geweigerd.map((g) => (
              <tr key={g.user_id}>
                <td className="font-medium text-white">{g.gebruikersnaam}</td>
                <td className="text-slate-400">{g.beoordeeld_door ?? "–"}</td>
                <td><Acties id={g.user_id} knoppen={[
                  { actie: "goedkeuren", label: "Alsnog goedkeuren" },
                  { actie: "verwijderen", label: "Account verwijderen", variant: "gevaar" },
                ]} /></td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      </div>
    </>
  );
}
