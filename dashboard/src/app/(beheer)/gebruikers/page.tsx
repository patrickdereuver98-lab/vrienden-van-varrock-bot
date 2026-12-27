import type { Metadata } from "next";

import { ActieFormulier, Knop, type Bevestiging } from "@/components/ActieFormulier";
import { Badge, Kaart, PaginaKop, Tabel } from "@/components/ui";
import { beheerGebruiker } from "@/lib/acties-accounts";
import { vereisAdmin } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd } from "@/lib/domein/tijd";

export const metadata: Metadata = { title: "Gebruikers" };

type Knoppen = { actie: string; label: string; variant?: "primair" | "secundair" | "gevaar"; bevestig?: Bevestiging }[];

function Acties({ id, knoppen }: { id: string; knoppen: Knoppen }) {
  return (
    <ActieFormulier actie={beheerGebruiker} className="flex flex-wrap gap-2">
      <input type="hidden" name="id" value={id} />
      {knoppen.map((k) => (
        <Knop key={k.actie} naam="actie" waarde={k.actie} variant={k.variant ?? "secundair"} bevestig={k.bevestig} klein>{k.label}</Knop>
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
  const clanleden = await data.clanledenPerDiscord(wachtend.flatMap((g) => (g.discord_id ? [g.discord_id] : [])));

  return (
    <>
      <PaginaKop
        titel="Gebruikers"
        uitleg="Wie in het dashboard mag. Nieuwe mensen loggen in met Discord; jij keurt ze hier goed. Beheerders kunnen alles behalve accounts beheren; admins kunnen ook dat. De AI-instellingen zijn alleen voor de eigenaar."
      />
      <div className="grid gap-6">
        {wachtend.length > 0 && <Kaart titel={`Aanvragen (${wachtend.length})`}>
          <Tabel koppen={["Gebruikersnaam", "Clanlid", "Aangevraagd", ""]} leeg={!wachtend.length}
            leegTekst="Niemand wacht op toegang.">
            {wachtend.map((g) => (
              <tr key={g.user_id}>
                <td className="font-medium text-tekst">{g.gebruikersnaam}</td>
                <td>
                  <Badge soort={clanleden.has(g.discord_id ?? "") ? "goud" : "neutraal"}>
                    {clanleden.get(g.discord_id ?? "") ?? "niet gekoppeld"}
                  </Badge>
                  <span className="block text-hulp text-tekst-3">Discord-ID {g.discord_id ?? "onbekend"}</span>
                </td>
                <td className="whitespace-nowrap text-tekst-2">{toonTijd(g.aangevraagd_op)}</td>
                <td><Acties id={g.user_id} knoppen={[
                  { actie: "goedkeuren", label: "Goedkeuren", variant: "primair" },
                  { actie: "weigeren", label: "Weigeren" },
                ]} /></td>
              </tr>
            ))}
          </Tabel>
        </Kaart>}

        <Kaart titel={`Met toegang (${actief.length})`}>
          <Tabel koppen={["Gebruikersnaam", "Rol", "Goedgekeurd door", ""]} leeg={!actief.length}
            leegTekst="Nog geen goedgekeurde accounts.">
            {actief.map((g) => (
              <tr key={g.user_id}>
                <td className="font-medium text-tekst">{g.gebruikersnaam}</td>
                <td><Badge soort={g.rol === "admin" ? "goud" : "neutraal"}>{g.eigenaar ? "eigenaar" : g.rol}</Badge></td>
                <td className="text-tekst-2">{g.beoordeeld_door ?? "–"}</td>
                <td>{g.user_id === ik.userId || g.eigenaar ? <span className="text-hulp text-tekst-3">{g.user_id === ik.userId ? "dit ben jij" : "eigenaar"}</span> : (
                  <Acties id={g.user_id} knoppen={[
                    g.rol === "admin"
                      ? { actie: "beheerder", label: "Maak beheerder" }
                      : { actie: "admin", label: "Maak admin" },
                    { actie: "weigeren", label: "Toegang intrekken", variant: "gevaar", bevestig: {
                      vraag: `Toegang van ${g.gebruikersnaam} intrekken?`,
                      uitleg: `${g.gebruikersnaam} kan dan direct niet meer inloggen. Je kunt later weer goedkeuren onder "Geweigerd of ingetrokken".`,
                      ja: "Toegang intrekken", nee: "Toegang houden",
                    } },
                  ]} />
                )}</td>
              </tr>
            ))}
          </Tabel>
        </Kaart>

        {geweigerd.length > 0 && <Kaart>
          <details>
          <summary className="cursor-pointer text-sm font-semibold">Geweigerd of ingetrokken ({geweigerd.length})</summary>
          <div className="mt-3">
          <Tabel koppen={["Gebruikersnaam", "Door", ""]} leeg={!geweigerd.length}
            leegTekst="Niemand geweigerd.">
            {geweigerd.map((g) => (
              <tr key={g.user_id}>
                <td className="font-medium text-tekst">{g.gebruikersnaam}</td>
                <td className="text-tekst-2">{g.beoordeeld_door ?? "–"}</td>
                <td><Acties id={g.user_id} knoppen={[
                  { actie: "goedkeuren", label: "Alsnog goedkeuren" },
                  { actie: "verwijderen", label: "Account verwijderen", variant: "gevaar", bevestig: {
                    vraag: `Account ${g.gebruikersnaam} verwijderen?`,
                    uitleg: "Het account verdwijnt helemaal. Wil diegene later weer toegang, dan moet er een nieuwe aanvraag komen.",
                    ja: "Account verwijderen", nee: "Bewaren",
                  } },
                ]} /></td>
              </tr>
            ))}
          </Tabel>
          </div>
          </details>
        </Kaart>}
      </div>
    </>
  );
}
