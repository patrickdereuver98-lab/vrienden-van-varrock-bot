import type { Metadata } from "next";

import { ActieFormulier, Knop } from "@/components/ActieFormulier";
import { Kaart, PaginaKop, Tabel } from "@/components/ui";
import { slaAiLimietenOp, slaBotIdentiteitOp, slaFunctiesOp, slaKanalenOp, slaRankOp } from "@/lib/acties";
import { vereisBeheerder } from "@/lib/auth";
import * as data from "@/lib/data";
import { slaEventInstellingenOp } from "@/lib/acties-events";
import { DAGEN, prijzenUit } from "@/lib/domein/events";
import { BOT, FEATURES, KANALEN } from "@/lib/domein/instellingen";

export const metadata: Metadata = { title: "Bot-instellingen" };

function Schakelaar({ naam, label, aan, uitleg }: { naam: string; label: string; aan: boolean; uitleg?: string }) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-4 py-2">
      <span>
        <span className="text-sm text-tekst">{label}</span>
        {uitleg && <span className="block text-xs text-tekst-3">{uitleg}</span>}
      </span>
      <input type="checkbox" name={naam} defaultChecked={aan} className="mt-1 size-4 accent-goud" />
    </label>
  );
}

function Getal({ naam, label, waarde, min, max, standaard, uitleg }: {
  naam: string; label: string; waarde: unknown; min: number; max: number; standaard?: number; uitleg?: string;
}) {
  const getal = typeof waarde === "number" ? waarde : Number(waarde ?? standaard ?? min) || (standaard ?? min);
  return (
    <div>
      <label className="label" htmlFor={naam}>{label}</label>
      <input id={naam} name={naam} type="number" min={min} max={max} required
        defaultValue={Math.min(max, Math.max(min, getal))} className="veld" />
      {uitleg && <p className="mt-1 text-xs text-tekst-3">{uitleg}</p>}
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

export default async function InstellingenPagina() {
  await vereisBeheerder();
  const [inst, tiers] = await Promise.all([data.instellingen(), data.rankTiers()]);
  const s = (k: string) => (inst[k] == null ? "" : String(inst[k]));

  return (
    <>
      <PaginaKop titel="Bot-instellingen" uitleg="Wijzigingen gelden direct: de bot leest de instellingen bij elke actie opnieuw." />
      <div className="grid gap-6 xl:grid-cols-3">
        <Kaart titel="Functies">
          <ActieFormulier actie={slaFunctiesOp}>
            <div className="divide-y divide-paneel-rand/60">
              <Schakelaar naam="test_mode" label="Testmodus" aan={inst.test_mode !== false}
                uitleg="Alles naar het testkanaal, geen DM's aan nieuwe leden, geen rolwijzigingen." />
              {Object.entries(FEATURES).map(([k, label]) => (
                <Schakelaar key={k} naam={`feature_${k}`} label={label} aan={inst[`feature_${k}`] !== false} />
              ))}
            </div>
            <div className="mt-4"><Knop>Opslaan</Knop></div>
          </ActieFormulier>
        </Kaart>

        <Kaart titel="Naam en prefix">
          <ActieFormulier actie={slaBotIdentiteitOp} className="space-y-4">
            <div>
              <label className="label" htmlFor="bot_bijnaam">Bijnaam in de server</label>
              <input id="bot_bijnaam" name="bot_bijnaam" maxLength={BOT.bijnaam_max} defaultValue={s("bot_bijnaam")}
                placeholder="Leeg = gewone botnaam" className="veld" />
            </div>
            <div>
              <label className="label" htmlFor="bot_prefix">Prefix voor commando&apos;s</label>
              <input id="bot_prefix" name="bot_prefix" required maxLength={BOT.prefix_max}
                defaultValue={s("bot_prefix") || BOT.prefix_standaard} className="veld max-w-24 font-mono" />
              <p className="mt-1 text-xs text-tekst-3">
                Bijvoorbeeld <code>{s("bot_prefix") || BOT.prefix_standaard}status</code>. Slash-commando&apos;s blijven ook werken.
              </p>
            </div>
            <Knop>Opslaan</Knop>
          </ActieFormulier>
        </Kaart>

        <Kaart titel="AI-limieten (Gemini)">
          <p className="mb-4 text-xs text-tekst-3">
            Geldt voor alle AI samen: felicitaties, eventberichten, welkom én bingo-screenshots. Is het op, dan gebruikt de
            bot de vaste teksten en beoordeelt de staff de bingo-screenshots. Bekijk je echte quotum in Google AI Studio.
            0 = geen grens. {aiGebruikTekst(inst.ai_gebruik)}
          </p>
          <ActieFormulier actie={slaAiLimietenOp} className="space-y-4">
            <Getal naam="ai_max_per_dag" label="AI-aanroepen per dag (totaal)" waarde={inst.ai_max_per_dag}
              standaard={18} min={0} max={100_000} uitleg="Gratis laag van gemini-2.5-flash: 20 per dag." />
            <Getal naam="ai_max_per_minuut" label="AI-aanroepen per minuut" waarde={inst.ai_max_per_minuut}
              standaard={4} min={0} max={1000} uitleg="Gratis laag: 5 per minuut." />
            <Getal naam="bingo_max_per_dag" label="Bingo-screenshots per lid per dag" waarde={inst.bingo_max_per_dag}
              standaard={30} min={0} max={1000} />
            <Knop>Opslaan</Knop>
          </ActieFormulier>
        </Kaart>

        <Kaart titel="BOTW en SOTW">
          <p className="mb-4 text-xs text-tekst-3">
            Live top 10: de bot vraagt per lopend event alleen de gains van die ene skill of boss op bij Wise Old Man
            (één verzoek). Voorstellen kosten geen WOM-verzoeken.
          </p>
          <ActieFormulier actie={slaEventInstellingenOp} className="space-y-4">
            <Getal naam="stand_interval_minuten" label="Live top 10 bijwerken elke … minuten" waarde={inst.stand_interval_minuten}
              standaard={60} min={15} max={1440} />
            <div>
              <label className="label" htmlFor="event_prijzen">Standaardprijzen voor voorstellen</label>
              <input id="event_prijzen" name="event_prijzen" maxLength={600} className="veld"
                defaultValue={prijzenUit(inst.event_prijzen ?? ["10M gp", "5M gp", "2M gp"]).join(", ")}
                placeholder="bv. 10M gp, 5M gp, 2M gp" />
              <p className="mt-1 text-xs text-tekst-3">Per plek, gescheiden door komma&apos;s. Leeg = geen prijzen.</p>
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="label" htmlFor="concept_startdag">Startdag</label>
                <select id="concept_startdag" name="concept_startdag" className="veld"
                  defaultValue={String(inst.concept_startdag ?? 6)}>
                  {DAGEN.map((d, i) => <option key={d} value={i}>{d}</option>)}
                </select>
              </div>
              <div>
                <label className="label" htmlFor="concept_starttijd">Starttijd</label>
                <input id="concept_starttijd" name="concept_starttijd" defaultValue={s("concept_starttijd") || "20:00"} className="veld" />
              </div>
            </div>
            <Getal naam="concept_duur_dagen" label="Duur van een voorstel (dagen)" waarde={inst.concept_duur_dagen}
              standaard={7} min={1} max={31} uitleg="Loopt er al een event van dezelfde soort, dan sluit het voorstel daar direct op aan." />
            <Knop>Opslaan</Knop>
          </ActieFormulier>
        </Kaart>

        <Kaart titel="Kanalen en tijden" className="xl:col-span-2">
          <p className="mb-4 text-xs text-tekst-3">
            Kanaal-ID kopiëren: zet in Discord de ontwikkelaarsmodus aan, klik met rechts op het kanaal en kies ‘ID kopiëren’.
          </p>
          <ActieFormulier actie={slaKanalenOp}>
            <div className="grid gap-4 sm:grid-cols-2">
              {Object.entries(KANALEN).map(([k, label]) => (
                <div key={k}>
                  <label className="label" htmlFor={`channel_${k}`}>{label}</label>
                  <input id={`channel_${k}`} name={`channel_${k}`} defaultValue={s(`channel_${k}`)} inputMode="numeric"
                    placeholder="Kanaal-ID" className="veld font-mono" />
                </div>
              ))}
              <div>
                <label className="label" htmlFor="daily_update_time">Dagelijkse event-tussenstand (UU:MM)</label>
                <input id="daily_update_time" name="daily_update_time" defaultValue={s("daily_update_time") || "10:00"} className="veld" />
              </div>
              <Getal naam="reminder_minutes" label="Herinnering vóór start/einde (min)" waarde={inst.reminder_minutes} min={5} max={1440} />
              <Getal naam="sync_interval_minutes" label="WOM-sync elke … minuten" waarde={inst.sync_interval_minutes} min={15} max={1440} />
              <Getal naam="rank_check_interval_minutes" label="Rank-check elke … minuten" waarde={inst.rank_check_interval_minutes} min={30} max={10080} />
              <Getal naam="wom_group_id" label="Wise Old Man groep-ID" waarde={inst.wom_group_id} min={1} max={10_000_000} />
            </div>
            <div className="mt-4"><Knop>Opslaan</Knop></div>
          </ActieFormulier>
        </Kaart>

        <Kaart titel="Rank-ladder" className="xl:col-span-3">
          <p className="mb-4 text-xs text-tekst-3">
            Automatische ranks gaan op diensttijd. Eind- en speciale ranks past de bot nooit aan. De Discord-rol krijgt
            een lid bij een automatische rank-up.
          </p>
          <Tabel koppen={["Rank", "Soort", "Dagen in clan nodig", "Discord-rol-ID", ""]}>
            {tiers.map((t) => (
              <tr key={t.name}>
                <td className="font-medium">{t.name}</td>
                <td className="text-tekst-2">{t.is_endpoint ? "eind/speciaal" : t.is_auto ? "automatisch" : "speciaal"}</td>
                <td colSpan={3} data-label="">
                  <ActieFormulier actie={slaRankOp} className="flex flex-wrap items-center justify-end gap-3 sm:justify-start">
                    <input type="hidden" name="naam" value={t.name} />
                    {t.is_auto ? (
                      <label className="flex items-center gap-2">
                        <input name="min_days" type="number" min={0} max={10000} defaultValue={t.min_days ?? 0}
                          className="veld w-24 sm:w-28" aria-label={`Dagen voor ${t.name}`} />
                        <span className="text-xs text-tekst-3 sm:hidden">dagen</span>
                      </label>
                    ) : <span className="hidden w-28 text-tekst-3 sm:inline">—</span>}
                    <input name="discord_role_id" defaultValue={t.discord_role_id ?? ""} placeholder="Rol-ID"
                      className="veld w-40 font-mono sm:w-56" aria-label={`Rol-ID voor ${t.name}`} />
                    <Knop variant="secundair">Opslaan</Knop>
                  </ActieFormulier>
                </td>
              </tr>
            ))}
          </Tabel>
        </Kaart>
      </div>
    </>
  );
}
