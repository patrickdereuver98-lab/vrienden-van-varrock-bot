import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { DiscordKiezer, type DiscordOptie } from "@/components/DiscordKiezer";
import { Kaart, kiesTab, PaginaKop, Schakelaar, Tabbladen, Tabel, type Tab } from "@/components/ui";
import {
  slaAiLimietenOp, slaBotIdentiteitOp, slaFunctiesOp, slaKanalenOp, slaLadderOp, slaStaffRolOp, startOpdracht,
} from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { slaEventInstellingenOp } from "@/lib/acties-events";
import { DAGEN, prijzenUit } from "@/lib/domein/events";
import { ladderVeld } from "@/lib/domein/ranks";
import { BOT, FEATURES, KANALEN } from "@/lib/domein/instellingen";

export const metadata: Metadata = { title: "Instellingen" };

const TABS: Tab[] = [
  { sleutel: "algemeen", label: "Algemeen" },
  { sleutel: "kanalen", label: "Kanalen en tijden" },
  { sleutel: "ranks", label: "Rank-ladder" },
  { sleutel: "events", label: "Events" },
  { sleutel: "ai", label: "AI" },
];

function Getal({ naam, label, waarde, min, max, standaard, uitleg }: {
  naam: string; label: string; waarde: unknown; min: number; max: number; standaard?: number; uitleg?: string;
}) {
  const getal = typeof waarde === "number" ? waarde : Number(waarde ?? standaard ?? min) || (standaard ?? min);
  return (
    <div>
      <label className="label" htmlFor={naam}>{label}</label>
      <input id={naam} name={naam} type="number" min={min} max={max} required
        defaultValue={Math.min(max, Math.max(min, getal))} className="veld" />
      {uitleg && <p className="mt-1 text-hulp text-tekst-3">{uitleg}</p>}
    </div>
  );
}

/** "Vandaag 7 van 18" uit de teller die de bot in `ai_gebruik` bijhoudt. */
function aiGebruikTekst(gebruik: unknown): string {
  if (!gebruik || typeof gebruik !== "object") return "Nog geen AI-aanroepen geteld.";
  const g = gebruik as { dag?: string; aantal?: number; max?: number };
  const max = g.max ? ` van ${g.max}` : "";
  return `Gebruikt op ${g.dag ?? "?"} (Amerikaanse dag, zoals Google telt): ${g.aantal ?? 0}${max}.`;
}

export default async function InstellingenPagina({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  await vereisBeheerder();
  const tab = kiesTab(TABS, (await searchParams).tab);
  const [inst, tiers, rollen, kanalen] = await Promise.all([
    data.instellingen(), data.rankTiers(), data.serverRollen(), data.serverKanalen(),
  ]);
  const s = (k: string) => (inst[k] == null ? "" : String(inst[k]));
  const rolOpties: DiscordOptie[] = rollen.map((r) => ({ id: r.id, naam: r.naam }));
  const kanaalOpties: DiscordOptie[] = kanalen.map((k) => ({ id: k.id, naam: k.naam, groep: k.categorie || undefined }));
  const vernieuwLijsten = (
    <ActieFormulier actie={startOpdracht} className="flex flex-wrap items-center gap-3">
      <input type="hidden" name="soort" value="server_lijsten" />
      <Knop variant="secundair" klein>Lijst vernieuwen</Knop>
      <span className="text-hulp text-tekst-3">
        {kanalen.length || rollen.length
          ? "Nieuw kanaal of nieuwe rol? De bot haalt de lijst elke 6 uur op, of nu met deze knop."
          : "De bot heeft de kanalen en rollen nog niet opgehaald. Klik op Lijst vernieuwen; tot die tijd vul je een ID in."}
      </span>
    </ActieFormulier>
  );

  return (
    <>
      <PaginaKop titel="Instellingen" uitleg="Wijzigingen gelden direct: de bot leest de instellingen bij elke actie opnieuw." />
      <Tabbladen tabs={TABS} actief={tab} basis="/instellingen" label="Onderdelen van de instellingen" />

      {tab === "algemeen" && (
        <div className="grid items-start gap-6 lg:grid-cols-2">
          <Kaart titel="Functies" uitleg="Zet onderdelen van de bot aan of uit.">
            <ActieFormulier actie={slaFunctiesOp} bewaak>
              <div className="divide-y divide-paneel-rand/60">
                <Schakelaar naam="test_mode" label="Testmodus" aan={inst.test_mode !== false}
                  uitleg="Alles naar het testkanaal, geen DM's aan nieuwe leden, geen rolwijzigingen." />
                {Object.entries(FEATURES).map(([k, label]) => (
                  <Schakelaar key={k} naam={`feature_${k}`} label={label} aan={inst[`feature_${k}`] !== false} />
                ))}
              </div>
              <div className="mt-4"><Knop>Functies opslaan</Knop></div>
            </ActieFormulier>
          </Kaart>

          <Kaart titel="Naam en prefix" uitleg="Hoe de bot heet in de server en waar commando's mee beginnen.">
            <ActieFormulier actie={slaBotIdentiteitOp} className="space-y-4" bewaak>
              <div>
                <label className="label" htmlFor="bot_bijnaam">Bijnaam in de server</label>
                <input id="bot_bijnaam" name="bot_bijnaam" maxLength={BOT.bijnaam_max} defaultValue={s("bot_bijnaam")}
                  placeholder="Leeg = gewone botnaam" className="veld" />
              </div>
              <div>
                <label className="label" htmlFor="bot_prefix">Prefix voor commando&apos;s</label>
                <input id="bot_prefix" name="bot_prefix" required maxLength={BOT.prefix_max} aria-describedby="prefix-uitleg"
                  defaultValue={s("bot_prefix") || BOT.prefix_standaard} className="veld max-w-24 font-mono" />
                <p id="prefix-uitleg" className="mt-1 text-hulp text-tekst-3">
                  Bijvoorbeeld <code>{s("bot_prefix") || BOT.prefix_standaard}status</code>. Slash-commando&apos;s blijven ook werken.
                </p>
              </div>
              <Knop>Naam en prefix opslaan</Knop>
            </ActieFormulier>
          </Kaart>

          <Kaart titel="Staff-rol"
            uitleg="Wie deze rol of een hogere heeft, telt als staff: staff-commando's in Discord gebruiken en met ✅ of ❌ beslissen over een drop-screenshot. Bij 🔎 tagt de bot deze rol. Wie de server of berichten mag beheren, telt altijd mee.">
            <ActieFormulier actie={slaStaffRolOp} className="flex flex-wrap items-end gap-3">
              <div className="min-w-60 flex-1">
                <label className="label" htmlFor="staff-rol">Staff vanaf rol</label>
                <DiscordKiezer id="staff-rol" naam="rol" soort="rol" opties={rolOpties}
                  waarde={typeof inst.event_staff_vanaf_rol === "string" ? inst.event_staff_vanaf_rol : ""}
                  leeg="Standaard: Captain en hoger" />
              </div>
              <Knop>Opslaan</Knop>
            </ActieFormulier>
            <div className="mt-4">{vernieuwLijsten}</div>
          </Kaart>
        </div>
      )}

      {tab === "kanalen" && (
        <Kaart titel="Kanalen en tijden"
          uitleg={kanalen.length
            ? "Kies per onderdeel het kanaal waar de bot post."
            : "Kanaal-ID kopiëren: zet in Discord de ontwikkelaarsmodus aan, klik met rechts op het kanaal en kies ‘ID kopiëren’."}>
          <div className="mb-5">{vernieuwLijsten}</div>
          <ActieFormulier actie={slaKanalenOp} bewaak>
            <h3 className="mb-3 text-sm font-semibold text-white">Kanalen</h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {Object.entries(KANALEN).map(([k, label]) => (
                <div key={k}>
                  <label className="label" htmlFor={`channel_${k}`}>{label}</label>
                  <DiscordKiezer id={`channel_${k}`} naam={`channel_${k}`} soort="kanaal" waarde={s(`channel_${k}`)}
                    opties={kanaalOpties} />
                </div>
              ))}
            </div>
            <h3 className="mb-3 mt-8 text-sm font-semibold text-white">Tijden en ritme</h3>
            <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              <Getal naam="reminder_minutes" label="Herinnering vóór start/einde (min)" waarde={inst.reminder_minutes} min={5} max={1440} />
              <Getal naam="sync_interval_minutes" label="WOM-sync elke … minuten" waarde={inst.sync_interval_minutes} min={15} max={1440} />
              <Getal naam="rank_check_interval_minutes" label="Rank-check elke … minuten" waarde={inst.rank_check_interval_minutes} min={30} max={10080} />
              <Getal naam="wom_group_id" label="Wise Old Man groep-ID" waarde={inst.wom_group_id} min={1} max={10_000_000} />
            </div>
            <div className="mt-6"><Knop>Kanalen en tijden opslaan</Knop></div>
          </ActieFormulier>
        </Kaart>
      )}

      {tab === "ranks" && (
        <Kaart titel="Rank-ladder"
          uitleg="Automatische ranks gaan op diensttijd. Eind- en speciale ranks past de bot nooit aan. De Discord-rol krijgt een lid bij een automatische rank-up.">
          <ActieFormulier actie={slaLadderOp} bewaak>
            <Tabel koppen={["Rank", "Soort", "Dagen in clan nodig", "Discord-rol"]}>
              {tiers.map((t) => (
                <tr key={t.name}>
                  <td className="font-medium text-white">{t.name}</td>
                  <td className="text-tekst-2">{t.is_endpoint ? "eind/speciaal" : t.is_auto ? "automatisch" : "speciaal"}</td>
                  <td>
                    {t.is_auto ? (
                      <input name={ladderVeld.dagen(t.name)} type="number" min={0} max={10000} defaultValue={t.min_days ?? 0}
                        className="veld w-28" aria-label={`Dagen in clan voor ${t.name}`} />
                    ) : <span className="text-tekst-3">n.v.t.</span>}
                  </td>
                  <td>
                    <DiscordKiezer id={`rol-${t.name.replace(/\W+/g, "-")}`} naam={ladderVeld.rol(t.name)} soort="rol" waarde={t.discord_role_id}
                      opties={rolOpties} leeg="Geen rol" className="veld w-48 sm:w-56" ariaLabel={`Discord-rol voor ${t.name}`} />
                  </td>
                </tr>
              ))}
            </Tabel>
            <div className="mt-5"><Knop>Ladder opslaan</Knop></div>
          </ActieFormulier>
          <div className="mt-5 border-t border-paneel-rand pt-4">{vernieuwLijsten}</div>
        </Kaart>
      )}

      {tab === "events" && (
        <Kaart titel="BOTW en SOTW" className="max-w-2xl"
          uitleg="Live top 10: de bot vraagt per lopend event alleen de gains van die ene skill of boss op bij Wise Old Man (één verzoek). Voorstellen kosten geen WOM-verzoeken.">
          <ActieFormulier actie={slaEventInstellingenOp} className="space-y-4" bewaak>
            <Getal naam="stand_interval_minuten" label="Live top 10 bijwerken elke … minuten" waarde={inst.stand_interval_minuten}
              standaard={60} min={15} max={1440} />
            <div>
              <label className="label" htmlFor="event_prijzen">Standaardprijzen voor voorstellen</label>
              <input id="event_prijzen" name="event_prijzen" maxLength={600} className="veld" aria-describedby="prijzen-uitleg"
                defaultValue={prijzenUit(inst.event_prijzen ?? ["10M gp", "5M gp", "2M gp"]).join(", ")}
                placeholder="bv. 10M gp, 5M gp, 2M gp" />
              <p id="prijzen-uitleg" className="mt-1 text-hulp text-tekst-3">Per plek, gescheiden door komma&apos;s. Leeg = geen prijzen.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="concept_startdag">Startdag van een voorstel</label>
                <select id="concept_startdag" name="concept_startdag" className="veld"
                  defaultValue={String(inst.concept_startdag ?? 6)}>
                  {DAGEN.map((d, i) => <option key={d} value={i}>{d}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="concept_starttijd">Starttijd (UU:MM)</label>
                <input id="concept_starttijd" name="concept_starttijd" defaultValue={s("concept_starttijd") || "20:00"} className="veld" />
              </div>
            </div>
            <Getal naam="concept_duur_dagen" label="Duur van een voorstel (dagen)" waarde={inst.concept_duur_dagen}
              standaard={7} min={1} max={31} uitleg="Loopt er al een event van dezelfde soort, dan sluit het voorstel daar direct op aan." />
            <Knop>Event-instellingen opslaan</Knop>
          </ActieFormulier>
        </Kaart>
      )}

      {tab === "ai" && (
        <Kaart titel="AI-limieten (Gemini)" className="max-w-2xl"
          uitleg="Geldt voor alle AI samen: felicitaties, eventberichten, welkom én bingo-screenshots. Is het op, dan gebruikt de bot de vaste teksten en beoordeelt de staff de bingo-screenshots.">
          <p className="mb-5 rounded-lg bg-paneel-hoog px-3 py-2 text-sm text-tekst-2">{aiGebruikTekst(inst.ai_gebruik)}</p>
          <ActieFormulier actie={slaAiLimietenOp} className="space-y-4" bewaak>
            <Getal naam="ai_max_per_dag" label="AI-aanroepen per dag (totaal)" waarde={inst.ai_max_per_dag}
              standaard={18} min={0} max={100_000} uitleg="Gratis laag van gemini-2.5-flash: 20 per dag. 0 = geen grens." />
            <Getal naam="ai_max_per_minuut" label="AI-aanroepen per minuut" waarde={inst.ai_max_per_minuut}
              standaard={4} min={0} max={1000} uitleg="Gratis laag: 5 per minuut. 0 = geen grens." />
            <Getal naam="bingo_max_per_dag" label="Bingo-screenshots per lid per dag" waarde={inst.bingo_max_per_dag}
              standaard={30} min={0} max={1000} />
            <Knop>AI-limieten opslaan</Knop>
          </ActieFormulier>
          <p className="mt-5 text-hulp text-tekst-3">Je echte quotum zie je in Google AI Studio.</p>
        </Kaart>
      )}
    </>
  );
}
