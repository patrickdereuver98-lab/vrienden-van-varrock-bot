import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DatumTijdVeld } from "@/components/DatumTijdVeld";
import { DiscordKiezer } from "@/components/DiscordKiezer";
import { Kaart, Melding, PaginaKop, Tabel } from "@/components/ui";
import { bewaarWiel, keurWiel, wielOpdracht, wielPetActief, wielPetCategorie, wielPrijsUitgekeerd } from "@/lib/acties-wiel";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { toonTijd, utcNaarLokaalVeld } from "@/lib/domein/tijd";
import { CATEGORIEEN, categorieenVan } from "@/lib/domein/wiel";

export const metadata: Metadata = { title: "Wheel of Pets" };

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
      {!w.kanaal && <Melding soort="waarschuwing">Kies hieronder eerst het kanaal. Daarna kun je de wielen draaien.</Melding>}

      {w.twijfel.length > 0 && (
        <Kaart titel="Nakijken" uitleg="De bot kon deze niet zelf beoordelen." className="mb-6">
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
                      <select name="ronde_id" aria-label="Welke pet" defaultValue={open.some((r) => r.id === i.ronde_id) ? i.ronde_id! : ""} className="veld w-auto">
                        <option value="">Welke pet?</option>
                        {open.map((r) => <option key={r.id} value={r.id}>{r.pet}{w.eerder.some((e) => e.id === r.id) ? " (eerder op het wiel)" : ""}</option>)}
                      </select>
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

      <Kaart titel="Nu op het wiel" uitleg={w.volgende ? `Volgende grote draai: ${toonTijd(w.volgende)}` : undefined} className="mb-6"
        actie={w.kanaal && (
          <ActieFormulier actie={wielOpdracht} stil>
            <Knop klein bevestig={{ vraag: "Alle wielen opnieuw draaien?", uitleg: "De bot plaatst in Discord een draaiend wiel per categorie.", ja: "Alles draaien" }}>Alles draaien</Knop>
          </ActieFormulier>
        )}>
        <ul className="space-y-4">
          {categorieen.map((c) => {
            const r = opWiel.get(c);
            return (
              <li key={c} className="flex flex-wrap items-end justify-between gap-3 border-b border-paneel-rand pb-4 last:border-0 last:pb-0">
                <div>
                  <p className="text-hulp text-tekst-3">{c}</p>
                  <p className="breed text-xl">{r?.pet ?? "Nog niets"}</p>
                  {r && <p className="text-hulp text-tekst-3">sinds {toonTijd(r.gestart_op, "datum")}</p>}
                </div>
                <div className="flex flex-wrap items-end gap-2">
                  <ActieFormulier actie={wielOpdracht}>
                    <input type="hidden" name="categorie" value={c} />
                    <div className="flex gap-2">
                      <select name="pet" required aria-label={`Pet voor het ${c}-wiel`} defaultValue="" className="veld w-auto">
                        <option value="">Kies een pet</option>
                        {w.pets.filter((p) => p.categorie === c && p.actief).map((p) => <option key={p.naam}>{p.naam}</option>)}
                      </select>
                      <Knop variant="secundair">Zet erop</Knop>
                    </div>
                  </ActieFormulier>
                  {w.kanaal && (
                    <ActieFormulier actie={wielOpdracht}>
                      <input type="hidden" name="categorie" value={c} />
                      <Knop bevestig={{ vraag: `Het ${c}-wiel draaien?`, uitleg: "De bot plaatst het draaiende wiel in Discord.", ja: "Draaien" }}>Draaien</Knop>
                    </ActieFormulier>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
        {!categorieen.length && <p className="text-sm text-tekst-3">De bot heeft de petlijst nog niet ingeladen. Kies een kanaal en wacht een minuut.</p>}
      </Kaart>

      <Kaart titel="Winnaars" className="mb-6">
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
      </Kaart>

      <Kaart titel="Instellingen" className="mb-6">
        <ActieFormulier actie={bewaarWiel} balk>
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm">Kanaal
              <DiscordKiezer id="kanaal" naam="kanaal" soort="kanaal" waarde={w.kanaal}
                opties={kanalen.map((k) => ({ id: k.id, naam: k.naam, groep: k.categorie }))} />
            </label>
            <label className="block text-sm">Rol voor de laatste winnaar
              <DiscordKiezer id="rol_id" naam="rol_id" soort="rol" waarde={w.config.rol_id} opties={rollen} />
            </label>
            <label className="block text-sm">Prijs
              <input name="prijs" defaultValue={w.config.prijs} maxLength={100} className="veld" />
            </label>
            <label className="block text-sm">Alles opnieuw draaien, elke … maanden (0 = niet)
              <input name="elke_maanden" type="number" min={0} max={12} defaultValue={w.config.elke_maanden} className="veld" />
            </label>
            <label className="block text-sm">Aankondigen, dagen van tevoren (0 = niet)
              <input name="aankondig_dagen" type="number" min={0} max={28} defaultValue={w.config.aankondig_dagen} className="veld" />
            </label>
            <div className="text-sm">
              <DatumTijdVeld name="volgende" label="Volgende grote draai" defaultValue={volgende} />
              <input type="hidden" name="volgende_was" value={volgende} />
            </div>
          </div>
        </ActieFormulier>
      </Kaart>

      <Kaart titel="Pets" uitleg="Haal een pet van het wiel als hij niet mee mag doen.">
        {categorieen.map((c) => {
          const pets = w.pets.filter((p) => p.categorie === c);
          return (
            <details key={c} className="border-b border-paneel-rand py-2 last:border-0">
              <summary className="min-h-10 cursor-pointer text-sm font-semibold">{c} ({pets.filter((p) => p.actief).length} van {pets.length})</summary>
              <ul className="mt-2 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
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
      </Kaart>
    </>
  );
}
