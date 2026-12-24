import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { DiscordKiezer } from "@/components/DiscordKiezer";
import { Keuzelijst } from "@/components/Keuzelijst";
import { PetZoeker } from "@/components/PetZoeker";
import { Badge, Kaart, Melding, PaginaKop, Tabel } from "@/components/ui";
import { VerversTerwijl } from "@/components/VerversTerwijl";
import { bewaarWiel, keurWiel, wielOpdracht, wielPetActief, wielPetCategorie, wielPrijsUitgekeerd } from "@/lib/acties-wiel";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { OPDRACHT_LABEL } from "@/lib/domein/opdrachten";
import { toonTijd, utcNaarLokaalVeld } from "@/lib/domein/tijd";
import { CATEGORIEEN, categorieenVan } from "@/lib/domein/wiel";

export const metadata: Metadata = { title: "Wheel of Pets" };

const STATUS: Record<string, string> = { wachtend: "Wacht", bezig: "Bezig", klaar: "Klaar", fout: "Mislukt" };

/** Wat er op de wielen staat, screenshots nakijken, winnaars en de instellingen. */
export default async function WielPagina() {
  await vereisBeheerder();
  const [w, kanalen, rollen] = await Promise.all([data.wiel(), data.serverKanalen(), data.serverRollen()]);
  const categorieen = categorieenVan(w.pets);
  const opWiel = new Map(w.rondes.map((r) => [r.categorie, r]));
  const open = [...w.rondes, ...w.eerder].filter((r) => !r.winnaar_inzending);
  const volgende = w.volgende ? utcNaarLokaalVeld(w.volgende) : "";

  return (
    <>
      <PaginaKop titel="Wheel of Pets" />
      <VerversTerwijl bezig={w.bezig} />
      {!w.kanaal && <Melding soort="waarschuwing">Kies hieronder eerst het kanaal. Daarna kun je de wielen draaien.</Melding>}

      {w.twijfel.length > 0 && (
        <Kaart titel="Nakijken" uitleg="De bot kon deze niet zelf beoordelen." className="mb-4">
          <ul className="space-y-6">
            {w.twijfel.map((i) => (
              <li key={i.id} className="flex flex-col gap-3 sm:flex-row">
                {w.screenshots[i.id] && (
                  <a href={w.screenshots[i.id]} target="_blank" rel="noreferrer" className="shrink-0">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src={w.screenshots[i.id]} alt={`Screenshot van ${i.naam ?? "onbekend"}`} className="max-h-48 rounded-lg border border-paneel-rand sm:w-72 sm:object-cover" />
                  </a>
                )}
                <div className="min-w-0 text-sm">
                  <p className="font-semibold">{i.naam ?? i.rsn ?? "Onbekend"} · {toonTijd(i.created_at, "kort")}</p>
                  <p className="text-tekst-2">{i.reden}</p>
                  <ActieFormulier actie={keurWiel} className="mt-3">
                    <input type="hidden" name="id" value={i.id} />
                    <div className="flex flex-wrap items-end gap-2">
                      <Keuzelijst name="ronde_id" aria-label="Welke pet" defaultValue={open.some((r) => r.id === i.ronde_id) ? i.ronde_id! : ""} className="veld w-auto">
                        <option value="">Welke pet?</option>
                        {open.map((r) => <option key={r.id} value={r.id}>{r.pet}{w.eerder.some((e) => e.id === r.id) ? " (eerder op het wiel)" : ""}</option>)}
                      </Keuzelijst>
                      <Knop naam="besluit" waarde="goed">Goedkeuren</Knop>
                      <Knop naam="besluit" waarde="fout" variant="secundair">Afkeuren</Knop>
                    </div>
                  </ActieFormulier>
                </div>
              </li>
            ))}
          </ul>
        </Kaart>
      )}
      {/* Vaste rijen van twee: naast elkaar even hoog, de petlijst onderaan. */}
      <div className="grid gap-4 lg:grid-cols-2">
      <Kaart titel="Nu op het wiel" uitleg={w.volgende ? `Volgende grote draai: ${toonTijd(w.volgende)}` : undefined}
        actie={w.kanaal && (
          <ActieFormulier actie={wielOpdracht} stil>
            <Knop klein bevestig={{ vraag: "Alle wielen opnieuw draaien?", uitleg: "De bot plaatst in Discord een draaiend wiel per categorie.", ja: "Alles draaien" }}>Alles draaien</Knop>
          </ActieFormulier>
        )}>
        <ul className="space-y-4">
          {categorieen.map((c) => {
            const r = opWiel.get(c);
            return (
              <li key={c} className="space-y-2 border-b border-paneel-rand pb-4 last:border-0 last:pb-0">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="breed min-w-0 truncate text-xl">{r?.pet ?? "Nog niets"}</p>
                  <p className="shrink-0 text-hulp text-tekst-3">{c}{r && ` · sinds ${toonTijd(r.gestart_op, "datum")}`}</p>
                </div>
                <ActieFormulier actie={wielOpdracht} >
                  <input type="hidden" name="categorie" value={c} />
                  <div className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
                    <PetZoeker label={`Pet voor het ${c}-wiel`} pets={w.pets.filter((p) => p.categorie === c && p.actief).map((p) => p.naam)} />
                    {w.kanaal && (
                      <Knop naam="actie" waarde="draai" bevestig={{ vraag: `Het ${c}-wiel draaien?`, uitleg: "De bot plaatst het draaiende wiel in Discord. Staat er een pet in de zoekbalk, dan stopt het wiel daarop.", ja: "Draaien" }}>Draaien</Knop>
                    )}
                  </div>
                </ActieFormulier>
              </li>
            );
          })}
        </ul>
        {!categorieen.length && <p className="text-sm text-tekst-3">De bot heeft de petlijst nog niet ingeladen. Kies een kanaal en wacht een minuut.</p>}
      </Kaart>
      <Kaart titel="Instellingen" uitleg="0 bij maanden of dagen: niet. Skilling-rol leeg: dezelfde als PvM.">
        <ActieFormulier actie={bewaarWiel} balk>
          {/* Elk veld: zelfde kop, zelfde veld, uitleg eronder. Zo staan de twee kolommen op één lijn. */}
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="kanaal">Kanaal</label>
              <DiscordKiezer id="kanaal" naam="kanaal" soort="kanaal" waarde={w.kanaal}
                opties={kanalen.map((k) => ({ id: k.id, naam: k.naam, groep: k.categorie }))} />
            </div>
            <div>
              <label className="label" htmlFor="prijs">Prijs</label>
              <input id="prijs" name="prijs" defaultValue={w.config.prijs} maxLength={100} className="veld" />
            </div>
            <div>
              <label className="label" htmlFor="rol_id">Rol voor de PvM-winnaar</label>
              <DiscordKiezer id="rol_id" naam="rol_id" soort="rol" waarde={w.config.rol_id} opties={rollen} />
            </div>
            <div>
              <label className="label" htmlFor="rol_id_skilling">Rol voor de Skilling-winnaar</label>
              <DiscordKiezer id="rol_id_skilling" naam="rol_id_skilling" soort="rol" waarde={w.config.rol_id_skilling} opties={rollen} />
            </div>
            <div>
              <label className="label" htmlFor="elke_maanden">Alles draaien, elke … maanden</label>
              <input id="elke_maanden" name="elke_maanden" type="number" min={0} max={12} defaultValue={w.config.elke_maanden} className="veld" />
            </div>
            <div>
              <label className="label" htmlFor="aankondig_dagen">Dagen vooraf aankondigen</label>
              <input id="aankondig_dagen" name="aankondig_dagen" type="number" min={0} max={28} defaultValue={w.config.aankondig_dagen} className="veld" />
            </div>
            <div>
              <DatumTijdVeld name="volgende" label="Volgende grote draai" defaultValue={volgende} />
              <input type="hidden" name="volgende_was" value={volgende} />
            </div>
          </div>
        </ActieFormulier>
      </Kaart>
      <Kaart titel="Wachtrij" actie={<Badge soort={w.online ? "goed" : "fout"}>{w.online ? "Bot online" : "Bot offline"}</Badge>}>
        <ul className="space-y-2">
          {w.taken.slice(0, 3).map((t) => {
            const categorie = typeof t.payload?.categorie === "string" && t.payload.categorie ? t.payload.categorie : "Alle wielen";
            return (
              <li key={t.id} className="flex items-start justify-between gap-3 text-sm">
                <div className="min-w-0">
                  <p className="font-medium">{OPDRACHT_LABEL[t.soort] ?? t.soort} · {categorie}</p>
                  <p className="truncate text-hulp text-tekst-3" title={t.resultaat ?? ""}>{toonTijd(t.created_at, "kort")}{t.resultaat ? ` · ${t.resultaat}` : ""}</p>
                </div>
                <Badge soort={t.status === "klaar" ? "goed" : t.status === "fout" ? "fout" : "info"}>{STATUS[t.status] ?? t.status}</Badge>
              </li>
            );
          })}
        </ul>
        {!w.taken.length && <p className="text-sm text-tekst-3">De wachtrij is leeg.</p>}
      </Kaart>
      <Kaart titel="Winnaars">
        <div className="max-h-44 overflow-auto">
        <Tabel koppen={["Wanneer", "Speler", "Pet", "Prijs", ""]} leeg={!w.winsten.length} leegTekst="Nog geen winnaars.">
          {w.winsten.map((i) => (
            <tr key={i.id}>
              <td className="whitespace-nowrap text-tekst-2">{toonTijd(i.gewonnen_op, "kort")}</td>
              <td className="font-medium">{i.rsn ?? i.naam}</td>
              <td>{i.pet}</td>
              <td>{i.prijs ?? "—"}</td>
              <td className="text-right">
                <ActieFormulier actie={wielPrijsUitgekeerd} stil>
                  <input type="hidden" name="id" value={i.id} />
                  <input type="hidden" name="uitgekeerd" value={i.prijs_uitgekeerd ? "nee" : "ja"} />
                  <Knop klein variant={i.prijs_uitgekeerd ? "ghost" : "secundair"}>{i.prijs_uitgekeerd ? "Uitgekeerd ✓" : "Markeer uitgekeerd"}</Knop>
                </ActieFormulier>
              </td>
            </tr>
          ))}
        </Tabel>
        </div>
      </Kaart>
      </div>

      <Kaart titel="Pets" uitleg="Gepakte pets gaan er vanzelf af. Hier zet je ze weer op het wiel." className="mt-4">
        <div className="grid items-start gap-x-4 lg:grid-cols-2">
        {categorieen.map((c) => {
          const pets = w.pets.filter((p) => p.categorie === c);
          return (
            <details key={c} className="min-w-0">
              <summary className="min-h-10 cursor-pointer text-sm font-semibold">{c} ({pets.filter((p) => p.actief).length} van {pets.length})</summary>
              <ul className="mt-2 max-h-56 space-y-2 overflow-auto pr-2">
                {pets.map((p) => (
                  <li key={p.naam} className="flex items-center justify-between gap-2 text-sm">
                    <span className={p.actief ? "" : "text-tekst-3 line-through"}>{p.naam}</span>
                    <div className="flex gap-1">
                    {CATEGORIEEN.filter((a) => a !== c).map((a) => (
                      <ActieFormulier key={a} actie={wielPetCategorie} stil>
                        <input type="hidden" name="naam" value={p.naam} />
                        <input type="hidden" name="categorie" value={a} />
                        <Knop klein variant="ghost">Naar {a}</Knop>
                      </ActieFormulier>
                    ))}
                    <ActieFormulier actie={wielPetActief} stil>
                      <input type="hidden" name="naam" value={p.naam} />
                      <input type="hidden" name="actief" value={p.actief ? "nee" : "ja"} />
                      <Knop klein variant="ghost">{p.actief ? "Eraf" : "Erop"}</Knop>
                    </ActieFormulier>
                    </div>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
        </div>
      </Kaart>
    </>
  );
}
